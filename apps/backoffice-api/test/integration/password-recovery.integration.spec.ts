import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { totpAt } from '../../src/admin-identity/crypto/totp.js';
import { LOGIN_ATTEMPTS_PER_MINUTE } from '../../src/admin-identity/login/login-rate-limit.js';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  loginWithPasskey,
  passwordStep,
  reauthenticate,
  startBackofficeTestApp,
  TEST_PASSWORD,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

const NEW_PASSWORD = 'a different battery staple';
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

interface ResetRow {
  id: string;
  codeHash: string;
  issuedByAccountId: string | null;
  usedAt: Date | null;
  revokedAt: Date | null;
}

describe('operator password change and reset (OA-R13)', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let invited = 0;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_password');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  beforeEach(async () => {
    // Leaves the process-wide login window and any reauthentication of the previous case.
    test.clock.advance(6 * 60_000);
    owner = { ...owner, token: await loginWithPasskey(test, owner) };
  });

  const newOperator = () => {
    invited += 1;
    return inviteOperator(test, owner, `operator${invited}@backoffice.test`);
  };
  const issue = (accountId: string, token = owner.token) =>
    test.http.post(`/accounts/${accountId}/password-reset`).set(bearer(token));
  const complete = (code: string, newPassword = NEW_PASSWORD) =>
    test.http.post('/auth/password-reset').send({ code, newPassword });
  const resetsOf = async (accountId: string) =>
    (
      await sandbox.admin.query<ResetRow>(
        `SELECT "id", "codeHash", "issuedByAccountId", "usedAt", "revokedAt" FROM ${sandbox.table('AdminPasswordReset')}
         WHERE "accountId" = $1 ORDER BY "createdAt", "id"`,
        [accountId],
      )
    ).rows;
  const auditOf = async (action: string, targetId: string) =>
    (
      await sandbox.admin.query<{
        actorType: string;
        actorAccountId: string | null;
        targetType: string;
        metadata: Record<string, unknown> | null;
      }>(
        `SELECT "actorType", "actorAccountId", "targetType", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
         WHERE "action" = $1::${'"AdminAuditAction"'} AND "targetId" = $2 AND "result" = 'SUCCEEDED'`,
        [action, targetId],
      )
    ).rows;
  const sessionEnd = async (token: string) =>
    (
      await sandbox.admin.query<{ revocationReason: string | null }>(
        `SELECT "revocationReason" FROM ${sandbox.table('AdminSession')} WHERE "tokenHash" = $1`,
        [sha256(token)],
      )
    ).rows[0]?.revocationReason;

  it('changes the own password only after a re-authentication, ends the other sessions and keeps this one', async () => {
    const operator = await newOperator();
    const other = await loginWithPasskey(test, operator);
    const refused = await test.http
      .post('/auth/password')
      .set(bearer(operator.token))
      .send({ newPassword: NEW_PASSWORD })
      .expect(403);
    expect(refused.body.error.code).toBe('reauthentication_required');
    await passwordStep(test, operator.email).expect(200);

    await reauthenticate(test, operator);
    await test.http
      .post('/auth/password')
      .set(bearer(operator.token))
      .send({ newPassword: NEW_PASSWORD })
      .expect(204);

    await test.http.get('/auth/session').set(bearer(operator.token)).expect(200);
    await test.http.get('/auth/session').set(bearer(other)).expect(401);
    expect(await sessionEnd(other)).toBe('PASSWORD_CHANGED');
    await passwordStep(test, operator.email, TEST_PASSWORD).expect(401);
    await passwordStep(test, operator.email, NEW_PASSWORD).expect(200);
    expect(await auditOf('PASSWORD_CHANGE', operator.accountId)).toEqual([
      {
        actorType: 'ADMIN',
        actorAccountId: operator.accountId,
        targetType: 'ADMIN_ACCOUNT',
        metadata: null,
      },
    ]);
  });

  it('ends a login that passed the password step with the old password', async () => {
    const operator = await newOperator();
    const started = await passwordStep(test, operator.email).expect(200);
    await reauthenticate(test, operator);
    await test.http
      .post('/auth/password')
      .set(bearer(operator.token))
      .send({ newPassword: NEW_PASSWORD })
      .expect(204);
    await test.http
      .post('/auth/login/passkey')
      .send({
        challengeId: started.body.challengeId,
        credential: operator.authenticator.authenticate(started.body.options),
      })
      .expect(401);
  });

  it('lets a re-authenticated owner issue a code for another active operator, never for the own account', async () => {
    const operator = await newOperator();
    const early = await issue(operator.accountId).expect(403);
    expect(early.body.error.code).toBe('reauthentication_required');
    await reauthenticate(test, owner);
    expect((await issue(owner.accountId).expect(409)).body.error.code).toBe('conflict');
    await issue('11111111-1111-4111-8111-111111111111').expect(404);

    // An operator without the owner role has no permission to issue one.
    await reauthenticate(test, operator);
    await issue(owner.accountId, operator.token).expect(403);
    expect(await resetsOf(owner.accountId)).toEqual([]);

    const issued = await issue(operator.accountId).expect(200);
    const { resetId, code, expiresAt } = issued.body as Record<string, string>;
    expect(new Date(expiresAt!).getTime() - test.clock.now().getTime()).toBe(15 * 60_000);
    const [row] = await resetsOf(operator.accountId);
    expect(row).toMatchObject({ id: resetId, issuedByAccountId: owner.accountId, usedAt: null });
    // Only the prefixed hash is stored, so the same code would not match an invitation.
    expect(row!.codeHash).toBe(sha256(`password-reset:${code}`));
    expect(row!.codeHash).not.toBe(sha256(`invitation:${code}`));
    expect(await auditOf('PASSWORD_RESET_ISSUE', operator.accountId)).toEqual([
      {
        actorType: 'ADMIN',
        actorAccountId: owner.accountId,
        targetType: 'ADMIN_ACCOUNT',
        metadata: { resetId, expiresInMinutes: 15 },
      },
    ]);
    expect(await test.metrics.render()).toMatch(
      /backoffice_security_events_total\{event="password_reset_issued"[^}]*\} 1/u,
    );
  });

  it('sets the password once with the code, ends every session and still asks for a second factor', async () => {
    const operator = await newOperator();
    await reauthenticate(test, owner);
    const { resetId, code } = (await issue(operator.accountId).expect(200)).body as Record<
      string,
      string
    >;
    const answer = await complete(code!).expect(204);
    expect(answer.body).toEqual({});
    expect(await sessionEnd(operator.token)).toBe('PASSWORD_RESET');
    await test.http.get('/auth/session').set(bearer(operator.token)).expect(401);
    await passwordStep(test, operator.email, TEST_PASSWORD).expect(401);

    // The new password alone opens a challenge, not a session.
    const step = await passwordStep(test, operator.email, NEW_PASSWORD).expect(200);
    expect(step.body).not.toHaveProperty('session');
    const login = await test.http
      .post('/auth/login/passkey')
      .send({
        challengeId: step.body.challengeId,
        credential: operator.authenticator.authenticate(step.body.options),
      })
      .expect(200);
    expect(login.body.session.scope).toBe('FULL');

    const again = await complete(code!, 'yet another long password').expect(401);
    expect(again.body.error.code).toBe('authentication_failed');
    expect(await auditOf('PASSWORD_RESET_COMPLETE', operator.accountId)).toEqual([
      {
        actorType: 'ADMIN',
        actorAccountId: operator.accountId,
        targetType: 'ADMIN_ACCOUNT',
        metadata: { resetId },
      },
    ]);
  });

  it('keeps TOTP a re-registration factor after a reset', async () => {
    const operator = await newOperator();
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bits = [...operator.totpSecret]
      .map((character) => alphabet.indexOf(character).toString(2).padStart(5, '0'))
      .join('');
    const secret = Buffer.from(
      (bits.match(/.{8}/gu) ?? []).map((byte) => Number.parseInt(byte, 2)),
    );
    await test.http
      .post('/auth/totp/confirm')
      .set(bearer(operator.token))
      .send({ code: totpAt(secret, test.clock.now()) })
      .expect(204);
    await reauthenticate(test, owner);
    const { code } = (await issue(operator.accountId).expect(200)).body as { code: string };
    await complete(code).expect(204);
    test.clock.advance(61_000);
    const step = await passwordStep(test, operator.email, NEW_PASSWORD).expect(200);
    const login = await test.http
      .post('/auth/login/totp')
      .send({ challengeId: step.body.challengeId, code: totpAt(secret, test.clock.now()) })
      .expect(200);
    expect(login.body.session.scope).toBe('RECOVERY');
  });

  it('refuses an expired code, a code a newer one replaced and an unknown code the same way', async () => {
    const operator = await newOperator();
    await reauthenticate(test, owner);
    const first = (await issue(operator.accountId).expect(200)).body as { code: string };
    const second = (await issue(operator.accountId).expect(200)).body as { code: string };
    const rows = await resetsOf(operator.accountId);
    expect(rows.map((row) => row.revokedAt !== null).sort()).toEqual([false, true]);
    const replaced = await complete(first.code).expect(401);
    test.clock.advance(15 * 60_000);
    const expired = await complete(second.code).expect(401);
    const unknown = await complete('unknown-code-0123456789').expect(401);
    const answers = [replaced, expired, unknown].map(
      (answer) => (answer.body as { error: { code: string } }).error.code,
    );
    expect(new Set(answers)).toEqual(new Set(['authentication_failed']));
    await passwordStep(test, operator.email).expect(200);
  });

  it('ends the pending code when the account is deactivated, and issues none for it', async () => {
    const operator = await newOperator();
    await reauthenticate(test, owner);
    const { code } = (await issue(operator.accountId).expect(200)).body as { code: string };
    await test.http
      .post(`/accounts/${operator.accountId}/deactivate`)
      .set(bearer(owner.token))
      .send({ reason: 'left the team' })
      .expect(204);
    expect((await resetsOf(operator.accountId))[0]?.revokedAt).not.toBeNull();
    await complete(code).expect(401);
    await issue(operator.accountId).expect(404);
    const { rows } = await sandbox.admin.query(
      `SELECT 1 FROM ${sandbox.table('AdminPasswordCredential')} WHERE "accountId" = $1`,
      [operator.accountId],
    );
    expect(rows).toEqual([]);
  });

  it('ends the pending reset code when the operator changes the password', async () => {
    const operator = await newOperator();
    await reauthenticate(test, owner);
    const { code } = (await issue(operator.accountId).expect(200)).body as { code: string };
    await reauthenticate(test, operator);
    await test.http
      .post('/auth/password')
      .set(bearer(operator.token))
      .send({ newPassword: NEW_PASSWORD })
      .expect(204);
    expect((await resetsOf(operator.accountId))[0]?.revokedAt).not.toBeNull();
    await complete(code, 'yet another long password').expect(401);
    await passwordStep(test, operator.email, NEW_PASSWORD).expect(200);
  });

  it('uses a code once when two requests bring it at the same time', async () => {
    const operator = await newOperator();
    await reauthenticate(test, owner);
    const { code } = (await issue(operator.accountId).expect(200)).body as { code: string };
    const answers = await Promise.all([
      complete(code, 'first concurrent password'),
      complete(code, 'second concurrent password'),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 401]);
    expect(await auditOf('PASSWORD_RESET_COMPLETE', operator.accountId)).toHaveLength(1);
  });

  /** Sessions waiting on a lock while they use this suite's account table. */
  const waitingOnAccount = async () => {
    const { rows } = await sandbox.admin.query<{ waiting: number }>(
      `SELECT count(DISTINCT blocked.pid)::int AS waiting
       FROM pg_locks blocked
       JOIN pg_locks used ON used.pid = blocked.pid AND used.relation = $1::regclass
       WHERE NOT blocked.granted`,
      [sandbox.table('AdminAccount')],
    );
    return rows[0]!.waiting;
  };

  /** Queues both requests on the account row lock in this order, then lets them run. */
  async function inLockOrder<A, B>(
    accountId: string,
    first: () => PromiseLike<A>,
    second: () => PromiseLike<B>,
  ): Promise<[A, B]> {
    const queued = async <T>(start: () => PromiseLike<T>, position: number) => {
      let settled = false;
      const answer = Promise.resolve(start()).finally(() => (settled = true));
      await expect
        .poll(async () => settled || (await waitingOnAccount()) >= position, { timeout: 5_000 })
        .toBe(true);
      return { answer };
    };
    await sandbox.admin.query('BEGIN');
    try {
      await sandbox.admin.query(
        `SELECT 1 FROM ${sandbox.table('AdminAccount')} WHERE "id" = $1 FOR NO KEY UPDATE`,
        [accountId],
      );
      const one = await queued(first, 1);
      const two = await queued(second, 2);
      await sandbox.admin.query('COMMIT');
      return await Promise.all([one.answer, two.answer]);
    } catch (error) {
      await sandbox.admin.query('ROLLBACK');
      throw error;
    }
  }

  /** The two ways to a new password, ready to send. */
  const newPasswordRequests = {
    change: async (operator: RegisteredOperator) => {
      await reauthenticate(test, operator);
      return () =>
        test.http
          .post('/auth/password')
          .set(bearer(operator.token))
          .send({ newPassword: NEW_PASSWORD });
    },
    reset: async (operator: RegisteredOperator) => {
      await reauthenticate(test, owner);
      const { code } = (await issue(operator.accountId).expect(200)).body as { code: string };
      return () => complete(code);
    },
  };

  it.each(['change', 'reset'] as const)(
    'refuses the old password to a login that waits behind the %s',
    async (way) => {
      const operator = await newOperator();
      const send = await newPasswordRequests[way](operator);
      const [replaced, login] = await inLockOrder(operator.accountId, send, () =>
        passwordStep(test, operator.email),
      );
      expect([replaced.status, login.status]).toEqual([204, 401]);
    },
  );

  it.each(['change', 'reset'] as const)(
    'ends the challenge of an old-password login that ran just before the %s',
    async (way) => {
      const operator = await newOperator();
      const send = await newPasswordRequests[way](operator);
      const [login, replaced] = await inLockOrder(
        operator.accountId,
        () => passwordStep(test, operator.email),
        send,
      );
      expect([login.status, replaced.status]).toEqual([200, 204]);
      await test.http
        .post('/auth/login/passkey')
        .send({
          challengeId: login.body.challengeId,
          credential: operator.authenticator.authenticate(login.body.options),
        })
        .expect(401);
    },
  );

  it('leaves no password on an account deactivated around a reset, whichever comes first', async () => {
    const deactivate = (accountId: string) => () =>
      test.http
        .post(`/accounts/${accountId}/deactivate`)
        .set(bearer(owner.token))
        .send({ reason: 'left the team' });
    const passwordsOf = async (accountId: string) =>
      (
        await sandbox.admin.query<{ accountId: string }>(
          `SELECT "accountId" FROM ${sandbox.table('AdminPasswordCredential')} WHERE "accountId" = $1`,
          [accountId],
        )
      ).rows;

    const reset = await newOperator();
    const sendFirst = await newPasswordRequests.reset(reset);
    const after = await inLockOrder(reset.accountId, sendFirst, deactivate(reset.accountId));
    expect(after.map((answer) => answer.status)).toEqual([204, 204]);
    expect(await passwordsOf(reset.accountId)).toEqual([]);

    const ended = await newOperator();
    const sendLast = await newPasswordRequests.reset(ended);
    const before = await inLockOrder(ended.accountId, deactivate(ended.accountId), sendLast);
    expect(before.map((answer) => answer.status)).toEqual([204, 401]);
    expect(await passwordsOf(ended.accountId)).toEqual([]);
  });

  it('ends the session of a login that finished just before the reset', async () => {
    const operator = await newOperator();
    const send = await newPasswordRequests.reset(operator);
    const started = await passwordStep(test, operator.email).expect(200);
    const [login, replaced] = await inLockOrder(
      operator.accountId,
      () =>
        test.http.post('/auth/login/passkey').send({
          challengeId: started.body.challengeId,
          credential: operator.authenticator.authenticate(started.body.options),
        }),
      send,
    );
    expect([login.status, replaced.status]).toEqual([200, 204]);
    await test.http.get('/auth/session').set(bearer(login.body.session.token)).expect(401);
  });

  it('counts code entries toward the process-wide login ceiling', async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt <= LOGIN_ATTEMPTS_PER_MINUTE; attempt += 1) {
      statuses.push((await complete('unknown-code-0123456789')).status);
    }
    expect(statuses.at(-1)).toBe(429);
    test.clock.advance(61_000);
    await complete('unknown-code-0123456789').expect(401);
  });
});
