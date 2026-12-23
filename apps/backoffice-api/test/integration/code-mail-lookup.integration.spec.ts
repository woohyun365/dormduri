import { randomUUID } from 'node:crypto';
import { hashAuthPersistenceDimension } from '@repo/account-data-access';
import {
  backofficeCodeMailLookupResponseSchema,
  backofficeUserDetailResponseSchema,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runLookupKeyCheck } from '../../src/platform/database/lookup-key-check.js';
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

const PURPOSE = 'SUPPORT_HANDLING';
const PURPOSES = ['SIGNUP', 'RESET_PASSWORD', 'CHANGE_PASSWORD', 'RECOVERY_EMAIL', 'FIND_EMAIL'];
/** The limits outside production, where this app runs. */
const LIMIT = 20;
const WINDOW_SECONDS = 600;

interface CodeRequest {
  readonly purpose?: string;
  readonly secondsAgo?: number;
  /** Left out for a request that had no one to mail. */
  readonly mail?: { status: string; attempts?: number; category?: string };
}

/**
 * The code requests of an address, on a real database with the grants of the runtime LOGIN user: the lookup reads only
 * what role-grant-matrix.csv opens, and the address is found by the hash the user API stores.
 */
describe('code mail lookup', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let sequence = 0;

  const address = () => `Student${(sequence += 1)}@school.test`;
  const lookup = (body: object, operator = support) =>
    test.http.post('/users/code-mail-lookup').set(bearer(operator.token)).send(body);
  const parsed = (response: { body: unknown }) =>
    backofficeCodeMailLookupResponseSchema.parse(response.body);

  /** Writes what the user API writes for one request: the request, and the code and its mail when there is someone to mail. */
  const request = async (email: string, options: CodeRequest = {}): Promise<Date> => {
    const { purpose = 'SIGNUP', secondsAgo = 0, mail } = options;
    const subjectKey = hashAuthPersistenceDimension(
      'subject',
      email.toLowerCase(),
      'local-auth-persistence-hmac-secret',
      'v1',
    );
    const { rows } = await sandbox.admin.query<{ createdAt: Date }>(
      `INSERT INTO ${sandbox.table('VerificationCodeRequestLog')} ("id", "subjectKey", "purpose", "requestIpKey", "createdAt")
       VALUES ($1, $2, $3::"VerificationCodePurpose", 'v1:secret-ip', now() - make_interval(secs => $4)) RETURNING "createdAt"`,
      [randomUUID(), subjectKey, purpose, secondsAgo],
    );
    const createdAt = rows[0]!.createdAt;
    if (mail) {
      const codeId = randomUUID();
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('VerificationCode')} ("id", "subjectKey", "purpose", "codeHash", "issuedAt", "codeExpiresAt", "requestIpKey")
         VALUES ($1, $2, $3::"VerificationCodePurpose", 'secret-code-hash', $4, $4, 'v1:secret-ip')`,
        [codeId, subjectKey, purpose, createdAt],
      );
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('AuthMailOutboxEvent')} ("id", "mailKind", "verificationCodeId", "purpose", "payloadCiphertext",
           "keyVersion", "status", "attemptCount", "providerErrorCategory", "providerMessageId", "updatedAt", "completedAt", "expiresAt")
         SELECT $1, enumlabel::"AuthMailKind", $2, $3::"VerificationCodePurpose", NULL, 'secret-version',
           $4::"AuthMailOutboxStatus", $5, $6, 'secret-message-id', now(), now(), now()
         FROM pg_enum WHERE enumtypid = '"AuthMailKind"'::regtype ORDER BY enumsortorder LIMIT 1`,
        [randomUUID(), codeId, purpose, mail.status, mail.attempts ?? 1, mail.category ?? null],
      );
    }
    return createdAt;
  };
  const audits = async () =>
    (
      await sandbox.admin.query<Record<string, unknown>>(
        `SELECT "targetType", "targetId", "result", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
         WHERE "action" = 'TARGET_VIEW' ORDER BY "occurredAt", "id"`,
      )
    ).rows;
  const audit = (matches: number) => ({
    targetType: 'USER_ACCOUNT',
    targetId: null,
    result: 'SUCCEEDED',
    metadata: { purpose: PURPOSE, lookup: 'CODE_MAIL', matches },
  });

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_code_mail');
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    for (const [operator, role] of [
      [support, 'SUPPORT_OPERATOR'],
      [editor, 'CONTENT_EDITOR'],
    ] as const) {
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
        [randomUUID(), operator.accountId, role],
      );
    }
  });

  beforeEach(async () => {
    await sandbox.admin.query(
      `DELETE FROM ${sandbox.table('AdminAuditEvent')} WHERE "action" = 'TARGET_VIEW'`,
    );
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('shows the requests of an address of no member with what became of each mail', async () => {
    const email = address();
    const failed = await request(email, {
      secondsAgo: 3_600,
      mail: { status: 'FAILED', attempts: 3, category: 'THROTTLED' },
    });
    const accepted = await request(email, { secondsAgo: 60, mail: { status: 'ACCEPTED' } });
    const unsent = await request(email, { purpose: 'RESET_PASSWORD', secondsAgo: 30 });
    // Not shown: past the seven days, and another address.
    await request(email, { secondsAgo: 8 * 24 * 3_600, mail: { status: 'ACCEPTED' } });
    await request(address(), { mail: { status: 'ACCEPTED' } });

    const response = await lookup({ email: ` ${email.toUpperCase()} `, purpose: PURPOSE }).expect(
      200,
    );
    const { requests } = parsed(response);
    expect(requests.truncated).toBe(false);
    expect(requests.items).toMatchObject([
      { purpose: 'RESET_PASSWORD', requestedAt: unsent.toISOString(), mail: null },
      {
        purpose: 'SIGNUP',
        requestedAt: accepted.toISOString(),
        mail: { status: 'ACCEPTED', attemptCount: 1, failureCategory: null },
      },
      {
        purpose: 'SIGNUP',
        requestedAt: failed.toISOString(),
        mail: { status: 'FAILED', attemptCount: 3, failureCategory: 'THROTTLED' },
      },
    ]);
    expect(response.text).not.toMatch(/secret|v1:/iu);
    expect(await audits()).toEqual([audit(3)]);
  });

  it('answers one limit line for each purpose and the wait of the purpose that reached it', async () => {
    const email = address();
    for (let index = 0; index < LIMIT; index += 1) await request(email, { secondsAgo: 100 });
    await request(email, { purpose: 'FIND_EMAIL', secondsAgo: 100 });
    // Out of the window, so not counted.
    await request(email, { purpose: 'FIND_EMAIL', secondsAgo: WINDOW_SECONDS + 5 });

    const { limits } = parsed(await lookup({ email, purpose: PURPOSE }).expect(200));
    expect(limits.map(({ purpose }) => purpose)).toEqual(PURPOSES);
    for (const line of limits) {
      expect(line, line.purpose).toMatchObject({ windowSeconds: WINDOW_SECONDS, limit: LIMIT });
    }
    expect(limits.map(({ requestCount }) => requestCount)).toEqual([LIMIT, 0, 0, 0, 1]);
    const [signup, ...others] = limits;
    expect(signup!.retryAfterSeconds).toBeGreaterThan(WINDOW_SECONDS - 130);
    expect(signup!.retryAfterSeconds).toBeLessThanOrEqual(WINDOW_SECONDS - 100);
    expect(others.map(({ retryAfterSeconds }) => retryAfterSeconds)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it('answers an address without requests with empty lists and records the search without the address', async () => {
    const response = await lookup({ email: address(), purpose: PURPOSE }).expect(200);
    expect(parsed(response).requests).toEqual({ items: [], truncated: false });
    expect(await audits()).toEqual([audit(0)]);
  });

  it('shows the same in the detail of the member with the address, and records it as that member only', async () => {
    const email = address();
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, $2, $3)`,
      [id, email, email.toLowerCase()],
    );
    await request(email, { purpose: 'CHANGE_PASSWORD', mail: { status: 'PENDING', attempts: 0 } });
    const detail = await test.http
      .get(`/users/${id}?purpose=${PURPOSE}`)
      .set(bearer(support.token))
      .expect(200);
    const { codeMail } = backofficeUserDetailResponseSchema.parse(detail.body);
    expect(codeMail?.requests.items).toMatchObject([
      { purpose: 'CHANGE_PASSWORD', mail: { status: 'PENDING', attemptCount: 0 } },
    ]);
    expect(codeMail?.limits.map(({ purpose }) => purpose)).toEqual(PURPOSES);
    expect(await audits()).toMatchObject([{ targetId: id, metadata: { purpose: PURPOSE } }]);
    // The lookup itself does not say that the address has a member, so its row does not either.
    await lookup({ email, purpose: PURPOSE }).expect(200);
    expect((await audits())[1]).toEqual(audit(1));
  });

  it('lets the deploy compare its key with the hash of the newest login, on the same grants', async () => {
    const check = (secret: string, keyVersion = 'v1') =>
      runLookupKeyCheck(sandbox.runtimeUrl, { secret, keyVersion });
    const login = async (secret: string, minutesAgo: number, withdrawn = false) => {
      const id = randomUUID();
      const email = address().toLowerCase();
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized", "deletedAt") VALUES ($1, $2, $2, $3)`,
        [id, email, withdrawn ? new Date() : null],
      );
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('AuthSecurityEvent')} ("id", "type", "targetUserId", "emailHash", "createdAt")
         VALUES ($1, 'LOGIN_SUCCESS', $2, $3, now() - make_interval(mins => $4))`,
        [
          randomUUID(),
          id,
          hashAuthPersistenceDimension('subject', email, secret, 'v1'),
          minutesAgo,
        ],
      );
    };
    await expect(check('shared')).resolves.toBe('unverified');
    await login('before', 20);
    await login('shared', 10);
    // The address of a withdrawn member is no longer the one that was hashed.
    await login('withdrawn', 0, true);
    await expect(check('shared')).resolves.toBe('match');
    await expect(check('before')).resolves.toBe('mismatch');
    await expect(check('shared', 'v2')).resolves.toBe('unverified');
  });

  it('refuses a role without the member permission and a request without an email or a fixed purpose', async () => {
    const email = address();
    await lookup({ email, purpose: PURPOSE }, editor).expect(403);
    for (const body of [
      { email },
      { purpose: PURPOSE },
      { email: 'student', purpose: PURPOSE },
      { email, purpose: 'CURIOUS' },
      { email, purpose: PURPOSE, nickname: 'x' },
    ]) {
      await lookup(body).expect(400);
    }
    expect(await audits()).toEqual([]);
  });

  it('counts each search as a view and raises the bulk view alert past 30 an hour', async () => {
    const bulkViews = async () =>
      Number(
        /backoffice_security_events_total\{event="bulk_target_view"[^}]*\} (\d+)/u.exec(
          await test.metrics.render(),
        )?.[1],
      );
    const before = await bulkViews();
    for (let index = 0; index < 30; index += 1) {
      await lookup({ email: address(), purpose: PURPOSE }).expect(200);
    }
    expect(await bulkViews()).toBe(before);
    await lookup({ email: address(), purpose: PURPOSE }).expect(200);
    expect(await bulkViews()).toBe(before + 1);
  });

  it('answers nothing when the search cannot be recorded (OA-R7)', async () => {
    const email = address();
    await request(email, { mail: { status: 'ACCEPTED' } });
    const table = sandbox.table('AdminAuditEvent');
    const { rows } = await sandbox.admin.query<{ columns: string }>(
      `SELECT string_agg(quote_ident(column_name), ', ') AS columns FROM information_schema.column_privileges
       WHERE table_schema = $1 AND table_name = 'AdminAuditEvent' AND grantee = 'backoffice_runtime' AND privilege_type = 'INSERT'`,
      [sandbox.schema],
    );
    await sandbox.admin.query(`REVOKE INSERT ON ${table} FROM backoffice_runtime`);
    try {
      const response = await lookup({ email, purpose: PURPOSE }).expect(500);
      expect(response.body).toMatchObject({ error: { code: 'internal_error' } });
      expect(response.text).not.toContain('ACCEPTED');
    } finally {
      await sandbox.admin.query(
        `GRANT INSERT (${rows[0]!.columns}) ON ${table} TO backoffice_runtime`,
      );
    }
  });
});
