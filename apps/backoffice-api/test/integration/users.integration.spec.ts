import { randomUUID } from 'node:crypto';
import { backofficeUserDetailResponseSchema } from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

interface MemberOptions {
  kind?: string;
  status?: string;
  withdrawn?: boolean;
  createdDaysAgo?: number;
}

interface Member {
  readonly id: string;
  readonly email: string;
  readonly nickname: string;
}

interface AuthEvent {
  type: string;
  targetUserId?: string | null;
  emailHash?: string | null;
  daysAgo?: number;
}

const hashOf = (digit: string) => `v1:${digit.repeat(64)}`;
const PURPOSE = 'SUPPORT_HANDLING';

/**
 * Member lookup and detail against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §11): the
 * exact match, the view audit written before the answer, and what the answer never holds.
 */
describe('backoffice member lookup', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let sequence = 0;

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );
  const lookup = (body: object, operator = support) =>
    test.http.post('/users/lookup').set(bearer(operator.token)).send(body);
  const detail = (id: string, operator = support, purpose: string = PURPOSE) =>
    test.http.get(`/users/${id}?purpose=${purpose}`).set(bearer(operator.token));
  const parsed = (response: { body: unknown }) =>
    backofficeUserDetailResponseSchema.parse(response.body);

  const member = async (options: MemberOptions = {}): Promise<Member> => {
    const { kind = 'MEMBER', status = 'ACTIVE', withdrawn = false, createdDaysAgo = 60 } = options;
    sequence += 1;
    const id = randomUUID();
    const email = `member${sequence}@school.test`;
    const nickname = `Nick${sequence}`;
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')}
         ("id", "email", "emailNormalized", "emailVerifiedAt", "status", "kind", "createdAt", "deletedAt")
       VALUES ($1, $2, $2, now(), $3::"UserAccountStatus", $4::"UserAccountKind", now() - make_interval(days => $5),
         CASE WHEN $6 THEN now() END)`,
      [id, email, status, kind, createdDaysAgo, withdrawn],
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserDisplayIdentity')} ("userId", "nickname", "nicknameNormalized") VALUES ($1, $2, $3)`,
      [id, nickname, nickname.toLowerCase()],
    );
    return { id, email, nickname };
  };
  const authEvent = async (event: AuthEvent): Promise<string> => {
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AuthSecurityEvent')}
         ("id", "type", "targetUserId", "emailHash", "requestIpHash", "userAgentHash", "metadata", "createdAt")
       VALUES ($1, $2::"AuthSecurityEventType", $3, $4, 'v1:secret-ip', 'v1:secret-agent', '{"k":"secret-metadata"}',
         now() - make_interval(days => $5))`,
      [id, event.type, event.targetUserId ?? null, event.emailHash ?? null, event.daysAgo ?? 0],
    );
    return id;
  };
  /** One row in every table the detail reads beside the account. */
  const history = async (target: Member) => {
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('LoginAttempt')} ("id", "emailNormalized", "failureCount", "lockedUntil", "lastFailedAt")
       VALUES ($1, $2, 5, now() + interval '10 minutes', now())`,
      [randomUUID(), target.email],
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AccountChangeEvent')} ("id", "userId", "type", "actorType", "reason")
       VALUES ($1, $2, 'PASSWORD_CHANGED', 'USER', 'secret-reason')`,
      [randomUUID(), target.id],
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserDisplayIdentityNicknameChangeEvent')} ("id", "userId", "source", "reason", "actorType",
         "previousNickname", "previousNicknameNormalized", "nextNickname", "nextNicknameNormalized", "changedAt")
       VALUES ($1, $2, 'USER_SELF', 'USER_REQUEST', 'USER', 'Before', 'before', $3, $4, now())`,
      [randomUUID(), target.id, target.nickname, target.nickname.toLowerCase()],
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAcademicIdentityChangeEvent')} ("id", "userId", "source", "reason", "actorType",
         "previousCollegeCode", "nextCollegeCode", "previousBirthYear", "nextBirthYear", "changedAt")
       SELECT $1, $2, 'USER_SELF', enumlabel::"AcademicIdentityChangeReason", 'USER', 'SECRET_COLLEGE', 'SECRET_NEXT', 1901, 1902, now()
       FROM pg_enum WHERE enumtypid = '"AcademicIdentityChangeReason"'::regtype ORDER BY enumsortorder LIMIT 1`,
      [randomUUID(), target.id],
    );
    await authEvent({ type: 'LOGIN_SUCCESS', targetUserId: target.id, emailHash: hashOf('a') });
  };
  const audits = async (operator = support) =>
    (
      await sandbox.admin.query<{
        targetType: string;
        targetId: string | null;
        result: string;
        metadata: Record<string, unknown>;
      }>(
        `SELECT "targetType", "targetId", "result", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
         WHERE "action" = 'TARGET_VIEW' AND "actorAccountId" = $1 ORDER BY "occurredAt", "id"`,
        [operator.accountId],
      )
    ).rows;
  const bulkViews = async () =>
    Number(
      /backoffice_security_events_total\{event="bulk_target_view"[^}]*\} (\d+)/u.exec(
        await test.metrics.render(),
      )?.[1],
    );

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_users');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await grantRole(support, 'SUPPORT_OPERATOR');
    await grantRole(editor, 'CONTENT_EDITOR');
  });

  // Every case starts with no recorded view, so none reaches the hourly limit by the views of another.
  beforeEach(async () => {
    await sandbox.admin.query(
      `DELETE FROM ${sandbox.table('AdminAuditEvent')} WHERE "action" = 'TARGET_VIEW'`,
    );
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('refuses both routes to a role without the member permission and records no view', async () => {
    const target = await member();
    await lookup({ email: target.email, purpose: PURPOSE }, editor).expect(403);
    await detail(target.id, editor).expect(403);
    expect(await audits(editor)).toEqual([]);
  });

  describe('lookup', () => {
    it('finds a member by the whole email or the whole nickname, in any letter case', async () => {
      const target = await member();
      for (const query of [
        { email: target.email },
        { email: ` ${target.email.toUpperCase()} ` },
        { nickname: target.nickname },
        { nickname: ` ${target.nickname.toUpperCase()} ` },
      ]) {
        const response = await lookup({ ...query, purpose: PURPOSE }).expect(200);
        expect(parsed(response).user, JSON.stringify(query)).toMatchObject({
          id: target.id,
          email: target.email,
          nickname: target.nickname,
        });
      }
      expect(await audits()).toEqual(
        Array.from({ length: 4 }, () => ({
          targetType: 'USER_ACCOUNT',
          targetId: target.id,
          result: 'SUCCEEDED',
          metadata: { purpose: PURPOSE },
        })),
      );
    });

    it('answers not_found to a part of an email or nickname and still records the search, without its text', async () => {
      const target = await member();
      const parts = [
        { email: target.email.slice(1) },
        { nickname: target.nickname.slice(0, -1) },
        { nickname: '%' },
        { nickname: `${target.nickname}x` },
      ];
      for (const query of parts) {
        const response = await lookup({ ...query, purpose: 'NICKNAME_REVIEW' }).expect(404);
        expect(response.body, JSON.stringify(query)).toMatchObject({
          error: { code: 'not_found' },
        });
      }
      expect(await audits()).toEqual(
        parts.map(() => ({
          targetType: 'USER_ACCOUNT',
          targetId: null,
          result: 'SUCCEEDED',
          metadata: { purpose: 'NICKNAME_REVIEW', lookup: 'MEMBER', matches: 0 },
        })),
      );
    });

    it('does not find a withdrawn member', async () => {
      const target = await member({ withdrawn: true });
      await lookup({ email: target.email, purpose: PURPOSE }).expect(404);
      await lookup({ nickname: target.nickname, purpose: PURPOSE }).expect(404);
    });

    it('refuses a request without a purpose, with both keys, or with an unknown purpose', async () => {
      const target = await member();
      for (const body of [
        { email: target.email },
        { email: target.email, nickname: target.nickname, purpose: PURPOSE },
        { email: target.email, purpose: 'CURIOUS' },
      ]) {
        await lookup(body).expect(400);
      }
      expect(await audits()).toEqual([]);
    });

    it('counts searches and opened members together and raises the bulk view alert past 30 an hour', async () => {
      const target = await member();
      const before = await bulkViews();
      for (let index = 0; index < 15; index += 1) {
        await lookup({ nickname: 'nobody', purpose: PURPOSE }).expect(404);
        await detail(target.id).expect(200);
      }
      expect(await bulkViews()).toBe(before);
      await lookup({ nickname: 'nobody', purpose: PURPOSE }).expect(404);
      expect(await bulkViews()).toBe(before + 1);
    });
  });

  describe('detail', () => {
    it('answers the overview, the lock and each history, and none of the values it must not show', async () => {
      const target = await member();
      await history(target);
      const response = await detail(target.id).expect(200);
      const body = parsed(response);

      expect(body.user).toMatchObject({
        id: target.id,
        kind: 'MEMBER',
        status: 'ACTIVE',
        withdrawnAt: null,
      });
      expect(body.user.lastLoginAt).not.toBeNull();
      expect(body.login).toMatchObject({ failureCount: 5 });
      expect(body.login!.lockRemainingSeconds).toBeGreaterThan(590);
      expect(body.login!.lockRemainingSeconds).toBeLessThanOrEqual(600);
      expect(body.authEvents.items).toMatchObject([
        { type: 'LOGIN_SUCCESS', severity: 'INFO', emailHashPrefix: 'aaaaaaaa' },
      ]);
      expect(body.accountChanges.items).toMatchObject([
        { type: 'PASSWORD_CHANGED', actorType: 'USER', operatorAuditEventId: null },
      ]);
      expect(body.nicknameChanges.items).toMatchObject([
        {
          source: 'USER_SELF',
          previousNickname: 'Before',
          nextNickname: target.nickname,
          operatorAuditEventId: null,
        },
      ]);
      expect(body.academicChanges.items).toMatchObject([
        { source: 'USER_SELF', actorType: 'USER' },
      ]);
      expect(body.codeMail!.requests).toEqual({ items: [], truncated: false });
      expect(body.codeMail!.limits).toHaveLength(5);
      expect(response.text).not.toMatch(/secret/iu);
      // The birth years as whole JSON values: a random id or a time can hold the same digits.
      expect(response.text).not.toMatch(/[:[,]"?190[12]"?[,}\]]/u);
      expect(response.text).not.toContain(hashOf('a'));
      expect(await audits()).toEqual([
        {
          targetType: 'USER_ACCOUNT',
          targetId: target.id,
          result: 'SUCCEEDED',
          metadata: { purpose: PURPOSE },
        },
      ]);
    });

    it('shows the failed logins and the lockout that name only the address, and no event of another address', async () => {
      const target = await member({ createdDaysAgo: 20 });
      const other = await member();
      const mine = [
        // The first login is past the shown period, and still tells the hash of the address.
        await authEvent({ type: 'LOGIN_FAILURE', emailHash: hashOf('b') }),
        await authEvent({ type: 'LOGIN_LOCKOUT', emailHash: hashOf('b') }),
        await authEvent({ type: 'SESSION_REVOKE_ALL', targetUserId: target.id }),
      ];
      const login = await authEvent({
        type: 'ACCOUNT_SIGNUP_SUCCEEDED',
        targetUserId: target.id,
        emailHash: hashOf('b'),
        daysAgo: 19,
      });
      // Another address, the same address before this account, and a member event of someone else.
      await authEvent({ type: 'LOGIN_FAILURE', emailHash: hashOf('c') });
      await authEvent({ type: 'LOGIN_FAILURE', emailHash: hashOf('b'), daysAgo: 25 });
      await authEvent({ type: 'LOGIN_SUCCESS', targetUserId: other.id, emailHash: hashOf('b') });

      const body = parsed(await detail(target.id).expect(200));
      expect(body.authEvents.items.map(({ id }) => id).sort()).toEqual([...mine, login].sort());
      expect(body.authEvents.truncated).toBe(false);
    });

    it('marks a synthetic account', async () => {
      const target = await member({ kind: 'SYNTHETIC_UNATTENDED' });
      expect(parsed(await detail(target.id).expect(200)).user.kind).toBe('SYNTHETIC_UNATTENDED');
    });

    it('shows a withdrawn member only by id, kind, status and times, also with history on record', async () => {
      const target = await member({ withdrawn: true });
      await history(target);
      const response = await detail(target.id).expect(200);
      const body = parsed(response);
      const none = { items: [], truncated: false };
      expect(body).toEqual({
        user: {
          id: target.id,
          kind: 'MEMBER',
          status: 'ACTIVE',
          suspendedUntil: null,
          createdAt: body.user.createdAt,
          withdrawnAt: body.user.withdrawnAt,
          email: null,
          emailVerifiedAt: null,
          nickname: null,
          lastLoginAt: null,
        },
        login: null,
        authEvents: none,
        accountChanges: none,
        nicknameChanges: none,
        academicChanges: none,
        codeMail: null,
      });
      expect(body.user.withdrawnAt).not.toBeNull();
      expect(response.text).not.toContain(target.nickname);
      expect(await audits()).toHaveLength(1);
    });

    it('answers not_found to an id of no member and records no view', async () => {
      await detail(randomUUID()).expect(404);
      await detail('not-an-id').expect(404);
      expect(await audits()).toEqual([]);
    });

    it('refuses a detail without a fixed purpose', async () => {
      const target = await member();
      await test.http.get(`/users/${target.id}`).set(bearer(support.token)).expect(400);
      await detail(target.id, support, 'CURIOUS').expect(400);
      expect(await audits()).toEqual([]);
    });
  });

  it('answers no member data when the view cannot be recorded (OA-R7)', async () => {
    const target = await member();
    const table = sandbox.table('AdminAuditEvent');
    const { rows } = await sandbox.admin.query<{ columns: string }>(
      `SELECT string_agg(quote_ident(column_name), ', ') AS columns FROM information_schema.column_privileges
       WHERE table_schema = $1 AND table_name = 'AdminAuditEvent' AND grantee = 'backoffice_runtime' AND privilege_type = 'INSERT'`,
      [sandbox.schema],
    );
    await sandbox.admin.query(`REVOKE INSERT ON ${table} FROM backoffice_runtime`);
    try {
      for (const response of [
        await detail(target.id).expect(500),
        await lookup({ email: target.email, purpose: PURPOSE }).expect(500),
        await lookup({ nickname: 'nobody', purpose: PURPOSE }).expect(500),
      ]) {
        expect(response.body).toMatchObject({ error: { code: 'internal_error' } });
        expect(response.text).not.toContain(target.email);
      }
    } finally {
      await sandbox.admin.query(
        `GRANT INSERT (${rows[0]!.columns}) ON ${table} TO backoffice_runtime`,
      );
    }
    await detail(target.id).expect(200);
  });
});
