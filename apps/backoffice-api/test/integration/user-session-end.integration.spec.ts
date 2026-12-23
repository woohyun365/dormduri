import { randomUUID } from 'node:crypto';
import { accountSessionEndChannel } from '@repo/account-data-access';
import {
  backofficeUserDetailResponseSchema,
  backofficeUserSessionEndResponseSchema,
} from '@repo/shared/backoffice';
import { Client, type Notification } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  adminDatabaseUrl,
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

const REASON = 'TAKEOVER_SUSPECTED';

/**
 * An operator ends every session of a member against real PostgreSQL as `dormduri_backoffice` with the grant table
 * applied (README §11): one transaction holds the audit row, the sessions, the member's two records and the signal the
 * user API closes the open connections by.
 */
describe('backoffice session end of a member', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let sequence = 0;

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );
  const member = async (): Promise<string> => {
    sequence += 1;
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized", "emailVerifiedAt")
       VALUES ($1, $2, $2, now())`,
      [id, `ended${sequence}@school.test`],
    );
    return id;
  };
  const session = async (userId: string, state: 'open' | 'expired' | 'revoked' = 'open') => {
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AuthSession')} ("id", "userId", "sessionTokenHash", "expiresAt", "revokedAt")
       VALUES ($1, $2, $1, now() + make_interval(hours => $3), CASE WHEN $4 THEN now() - interval '1 day' END)`,
      [id, userId, state === 'expired' ? -1 : 1, state === 'revoked'],
    );
    return id;
  };
  const end = (userId: string, operator = support, body: object = { reason: REASON }) =>
    test.http.post(`/users/${userId}/sessions/end`).set(bearer(operator.token)).send(body);
  const sessionsOf = async (userId: string) =>
    (
      await sandbox.admin.query<{ id: string; revokedAt: Date | null }>(
        `SELECT "id", "revokedAt" FROM ${sandbox.table('AuthSession')} WHERE "userId" = $1`,
        [userId],
      )
    ).rows;
  const openSessionsOf = async (userId: string) =>
    (await sessionsOf(userId)).filter(({ revokedAt }) => revokedAt === null).map(({ id }) => id);
  /** What the action writes about the member, the audit row included. */
  const recordsOf = async (userId: string) => {
    const audits = await sandbox.admin.query<{ id: string }>(
      `SELECT "id", "actorAccountId", "targetType", "result", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
       WHERE "action" = 'USER_SESSIONS_END' AND "targetId" = $1 ORDER BY "occurredAt", "id"`,
      [userId],
    );
    const events = await sandbox.admin.query(
      `SELECT "type", "severity", "actorUserId", "sessionId", "emailHash", "requestIpHash", "userAgentHash", "metadata"
       FROM ${sandbox.table('AuthSecurityEvent')} WHERE "targetUserId" = $1 ORDER BY "createdAt", "id"`,
      [userId],
    );
    const changes = await sandbox.admin.query(
      `SELECT "type", "actorType", "actorUserId", "reason", "metadata", "operatorAuditEventId"
       FROM ${sandbox.table('AccountChangeEvent')} WHERE "userId" = $1 ORDER BY "createdAt", "id"`,
      [userId],
    );
    return { audits: audits.rows, events: events.rows, changes: changes.rows };
  };
  const NO_RECORDS = { audits: [], events: [], changes: [] };

  /** The payloads that reach the channel of this schema while `work` runs. */
  const signalsDuring = async (work: () => Promise<void>): Promise<string[]> => {
    const channel = accountSessionEndChannel(sandbox.schema);
    const payloads: string[] = [];
    const listen = (message: Notification) => {
      if (message.channel === channel) payloads.push(message.payload ?? '');
    };
    sandbox.admin.on('notification', listen);
    await sandbox.admin.query(`LISTEN "${channel}"`);
    try {
      await work();
      // The server sends pending notifications before the answer of the next statement.
      await sandbox.admin.query('SELECT 1');
    } finally {
      await sandbox.admin.query(`UNLISTEN "${channel}"`);
      sandbox.admin.off('notification', listen);
    }
    return payloads;
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_session_end');
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await grantRole(support, 'SUPPORT_OPERATOR');
    await grantRole(editor, 'CONTENT_EDITOR');
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('ends the open sessions of one member and records it, without a new reauthentication', async () => {
    const [target, bystander] = [await member(), await member()];
    await session(target);
    await session(target);
    const expired = await session(target, 'expired');
    await session(target, 'revoked');
    const other = await session(bystander);
    const account = `SELECT * FROM ${sandbox.table('UserAccount')} WHERE "id" = $1`;
    const before = (await sandbox.admin.query(account, [target])).rows;

    let body: unknown;
    const signals = await signalsDuring(async () => {
      body = (await end(target).expect(200)).body;
    });

    expect(backofficeUserSessionEndResponseSchema.parse(body)).toEqual({ endedSessionCount: 2 });
    expect(await openSessionsOf(target)).toEqual([expired]);
    expect(await openSessionsOf(bystander)).toEqual([other]);
    expect((await sandbox.admin.query(account, [target])).rows).toEqual(before);
    const records = await recordsOf(target);
    expect(records).toEqual({
      audits: [
        {
          id: expect.any(String) as string,
          actorAccountId: support.accountId,
          targetType: 'USER_ACCOUNT',
          result: 'SUCCEEDED',
          metadata: { reason: REASON },
        },
      ],
      events: [
        {
          type: 'SESSION_REVOKE_ALL',
          severity: 'WARNING',
          actorUserId: null,
          sessionId: null,
          emailHash: null,
          requestIpHash: null,
          userAgentHash: null,
          metadata: { reason: 'revoke_all', revokedCount: 2 },
        },
      ],
      changes: [
        {
          type: 'SESSIONS_ENDED_BY_OPERATOR',
          actorType: 'ADMIN',
          actorUserId: null,
          reason: null,
          metadata: null,
          operatorAuditEventId: records.audits[0]!.id,
        },
      ],
    });
    // The user API instances of this schema hear one message that names the member and nothing else.
    expect(signals.map((payload) => JSON.parse(payload) as unknown)).toEqual([
      { userIds: [target] },
    ]);
  });

  it('answers 0 the second time, records it again and signals nothing', async () => {
    const target = await member();
    await session(target);
    await end(target).expect(200, { endedSessionCount: 1 });

    const signals = await signalsDuring(async () => {
      await end(target).expect(200, { endedSessionCount: 0 });
    });

    expect(signals).toEqual([]);
    const records = await recordsOf(target);
    expect(records.audits).toHaveLength(2);
    expect(records.events).toHaveLength(2);
    expect(records.changes).toHaveLength(2);
  });

  it('shows the change in the member detail with the audit event of the operator', async () => {
    const target = await member();
    await end(target).expect(200);
    const [audit] = (await recordsOf(target)).audits;

    const response = await test.http
      .get(`/users/${target}?purpose=SUPPORT_HANDLING`)
      .set(bearer(support.token))
      .expect(200);

    expect(
      backofficeUserDetailResponseSchema.parse(response.body).accountChanges.items,
    ).toMatchObject([
      { type: 'SESSIONS_ENDED_BY_OPERATOR', actorType: 'ADMIN', operatorAuditEventId: audit!.id },
    ]);
  });

  it('refuses an operator without the permission, a bad reason and a bad id, and changes nothing', async () => {
    const target = await member();
    const open = await session(target);

    await end(target, editor).expect(403);
    await end(target, support, {}).expect(400);
    await end(target, support, { reason: 'CURIOUS' }).expect(400);
    await end(target, support, { reason: REASON, note: 'text' }).expect(400);
    await end('not-an-id').expect(404);

    expect(await openSessionsOf(target)).toEqual([open]);
    expect(await recordsOf(target)).toEqual(NO_RECORDS);
  });

  it('answers not_found for no member and conflict for a withdrawn one, and leaves nothing', async () => {
    const missing = randomUUID();
    const withdrawn = await member();
    const left = await session(withdrawn);
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('UserAccount')} SET "deletedAt" = now() WHERE "id" = $1`,
      [withdrawn],
    );

    const signals = await signalsDuring(async () => {
      expect((await end(missing).expect(404)).body).toMatchObject({ error: { code: 'not_found' } });
      expect((await end(withdrawn).expect(409)).body).toMatchObject({
        error: { code: 'conflict' },
      });
    });

    expect(signals).toEqual([]);
    expect(await recordsOf(missing)).toEqual(NO_RECORDS);
    expect(await recordsOf(withdrawn)).toEqual(NO_RECORDS);
    // The write of a refused request is taken back too.
    expect(await openSessionsOf(withdrawn)).toEqual([left]);
  });

  it('waits for a withdrawal under way and then refuses, with no record', async () => {
    const target = await member();
    await session(target);
    const withdrawal = new Client({ connectionString: adminDatabaseUrl() });
    await withdrawal.connect();
    try {
      await withdrawal.query('BEGIN');
      await withdrawal.query(
        `UPDATE ${sandbox.table('UserAccount')} SET "deletedAt" = now() WHERE "id" = $1`,
        [target],
      );
      await withdrawal.query(
        `UPDATE ${sandbox.table('AuthSession')} SET "revokedAt" = now() WHERE "userId" = $1`,
        [target],
      );

      const answer = end(target).then((response) => response);
      await expect
        .poll(
          async () =>
            (
              await sandbox.admin.query<{ waiting: number }>(
                `SELECT count(*)::int AS "waiting" FROM pg_stat_activity
                 WHERE "wait_event_type" = 'Lock' AND "query" LIKE '%"AuthSession"%' AND "query" LIKE $1`,
                [`%${sandbox.schema}%`],
              )
            ).rows[0]!.waiting,
          { timeout: 5_000 },
        )
        .toBe(1);
      await withdrawal.query('COMMIT');

      expect((await answer).status).toBe(409);
    } finally {
      await withdrawal.end();
    }
    expect(await recordsOf(target)).toEqual(NO_RECORDS);
  });

  it.each(['AuthSecurityEvent', 'AccountChangeEvent', 'AdminAuditEvent'])(
    'keeps the sessions and signals nothing when %s cannot be written',
    async (table) => {
      const target = await member();
      const open = await session(target);
      await sandbox.admin.query(
        `CREATE FUNCTION ${sandbox.table('refuse_insert')}() RETURNS trigger LANGUAGE plpgsql
           AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
      );
      await sandbox.admin.query(
        `CREATE TRIGGER "refuse_insert" BEFORE INSERT ON ${sandbox.table(table)}
         FOR EACH ROW EXECUTE FUNCTION ${sandbox.table('refuse_insert')}()`,
      );
      let signals: string[];
      try {
        signals = await signalsDuring(async () => {
          await end(target).expect(500);
        });
      } finally {
        await sandbox.admin.query(`DROP FUNCTION ${sandbox.table('refuse_insert')}() CASCADE`);
      }

      expect(signals).toEqual([]);
      expect(await openSessionsOf(target)).toEqual([open]);
      expect(await recordsOf(target)).toEqual(NO_RECORDS);
    },
  );
});
