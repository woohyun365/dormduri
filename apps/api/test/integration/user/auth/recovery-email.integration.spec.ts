import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  findEmailVerifyResponseSchema,
  recoveryEmailCodeResponseSchema,
  recoveryEmailSaveResponseSchema,
  recoveryEmailStatusResponseSchema,
} from '@repo/account-contract';
import {
  DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
} from '#user/auth/config/auth.config.js';
import { hashAuthPersistenceDimension } from '@repo/account-data-access';
import { AUTH_CODE_REQUEST_MIN_RESPONSE_MILLISECONDS } from '#user/auth/verification/request/auth-verification-timing.policy.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  applyCodeRequestEnv,
  createAuthHttpBoundary,
  readProductionCodeRequestDefaults,
  type CodeRequestDefaults,
} from './auth-http-boundary.fixture.js';
import { createSessionHttp, SESSION_PASSWORD } from './session-http.fixture.js';

const subjectKeyOf = (email: string) =>
  hashAuthPersistenceDimension(
    'subject',
    email,
    process.env.AUTH_PERSISTENCE_HMAC_SECRET ?? DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
    process.env.AUTH_PERSISTENCE_HMAC_KEY_VERSION ?? DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  );

// The optional recovery email and the public find-email check (authentication AU-R159~AU-R162) through the HTTP
// routes with the production code request limits.
describe('Recovery email and find-email HTTP boundary', () => {
  let production: CodeRequestDefaults;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    production = await readProductionCodeRequestDefaults();
    restoreEnv = applyCodeRequestEnv(production);
  });
  afterAll(() => restoreEnv?.());

  const suite = useIntegrationTestSuite('auth_recovery_email');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  const bearer = (accessToken: string) => `Bearer ${accessToken}`;

  function readStatus(accessToken: string) {
    return request(auth.server())
      .get('/auth/recovery-email')
      .set('Authorization', bearer(accessToken));
  }

  function requestCode(accessToken: string, body: Record<string, unknown>) {
    return request(auth.server())
      .post('/auth/recovery-email/code')
      .set('Authorization', bearer(accessToken))
      .send(body);
  }

  function save(accessToken: string, email: string, code: string) {
    return request(auth.server())
      .post('/auth/recovery-email')
      .set('Authorization', bearer(accessToken))
      .send({ email, code });
  }

  function remove(accessToken: string) {
    return request(auth.server())
      .delete('/auth/recovery-email')
      .set('Authorization', bearer(accessToken));
  }

  function findCode(email: string) {
    return request(auth.server()).post('/auth/find-email/code').send({ email });
  }

  function findVerify(email: string, code: string) {
    return request(auth.server()).post('/auth/find-email/verify').send({ email, code });
  }

  async function member(email: string) {
    const account = await sessions.createAccount(email);
    const signedIn = await sessions.signIn(email);
    return { id: account.id, accessToken: signedIn.accessToken };
  }

  async function register(accessToken: string, email: string, consent = true) {
    await requestCode(accessToken, consent ? { email, consent: true } : { email }).expect(200, {
      success: true,
    });
    const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);
    const saved = await save(accessToken, email, code).expect(200);
    return recoveryEmailSaveResponseSchema.parse(saved.body);
  }

  function mailCount(mailKind: 'RECOVERY_EMAIL_VERIFICATION' | 'FIND_EMAIL_VERIFICATION') {
    return suite.prisma.authMailOutboxEvent.count({ where: { mailKind } });
  }

  async function addressRecords(email: string) {
    const subjectKey = subjectKeyOf(email);
    const purpose = { in: ['RECOVERY_EMAIL', 'FIND_EMAIL'] as ('RECOVERY_EMAIL' | 'FIND_EMAIL')[] };
    return {
      codes: await suite.prisma.verificationCode.count({ where: { subjectKey, purpose } }),
      requestLogs: await suite.prisma.verificationCodeRequestLog.count({
        where: { subjectKey, purpose },
      }),
    };
  }

  describe('registering', () => {
    it('refuses a school address and the login email before any code', async () => {
      const signedIn = await member('recovery-school@kangwon.ac.kr');

      for (const email of ['someone@kangwon.ac.kr', 'recovery-school@kangwon.ac.kr']) {
        const response = await requestCode(signedIn.accessToken, { email, consent: true }).expect(
          200,
        );
        expect(recoveryEmailCodeResponseSchema.parse(response.body)).toMatchObject({
          success: false,
          code: 'AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS',
        });
      }
      expect(await mailCount('RECOVERY_EMAIL_VERIFICATION')).toBe(0);
    });

    it('asks for consent on a first registration and sends no code without it', async () => {
      const signedIn = await member('recovery-consent@kangwon.ac.kr');

      const response = await requestCode(signedIn.accessToken, {
        email: 'consent-backup@example.com',
      }).expect(200);

      expect(response.body).toMatchObject({
        success: false,
        code: 'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED',
      });
      expect(await mailCount('RECOVERY_EMAIL_VERIFICATION')).toBe(0);
    });

    it('saves the address only once the code sent to it is right, with the consent time', async () => {
      const signedIn = await member('recovery-save@kangwon.ac.kr');
      const email = 'save-backup@example.com';
      await requestCode(signedIn.accessToken, { email, consent: true }).expect(200, {
        success: true,
      });
      const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);
      const wrong = code === '000000' ? '111111' : '000000';

      const refused = await save(signedIn.accessToken, email, wrong).expect(200);
      expect(refused.body).toMatchObject({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      });
      expect(await suite.prisma.userRecoveryEmail.count()).toBe(0);

      const saved = await save(signedIn.accessToken, email, code).expect(200);
      expect(recoveryEmailSaveResponseSchema.parse(saved.body)).toEqual({
        success: true,
        email,
        replaced: false,
      });
      const row = await suite.prisma.userRecoveryEmail.findUniqueOrThrow({
        where: { userId: signedIn.id },
      });
      expect(row).toMatchObject({ email, emailNormalized: email });
      expect(row.consentedAt).toEqual(row.verifiedAt);
      const status = await readStatus(signedIn.accessToken).expect(200);
      expect(recoveryEmailStatusResponseSchema.parse(status.body)).toEqual({
        status: 'REGISTERED',
        email,
      });
      // The code is used up: the same code saves nothing again.
      await save(signedIn.accessToken, email, code)
        .expect(200)
        .expect((response) => {
          expect(response.body).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });
        });
    });

    it('replaces the address without asking consent again and deletes the earlier one at once', async () => {
      const signedIn = await member('recovery-replace@kangwon.ac.kr');
      const first = 'first-backup@example.com';
      const second = 'second-backup@example.com';
      await register(signedIn.accessToken, first);
      await findCode(first).expect(200, { success: true });
      expect((await addressRecords(first)).codes).toBeGreaterThan(0);

      const replaced = await register(signedIn.accessToken, second, false);

      expect(replaced).toEqual({ success: true, email: second, replaced: true });
      expect(
        await suite.prisma.userRecoveryEmail.findMany({ select: { emailNormalized: true } }),
      ).toEqual([{ emailNormalized: second }]);
      expect(await addressRecords(first)).toEqual({ codes: 0, requestLogs: 0 });
    });

    it('registers nothing with the code of a change once the address is deleted, which takes that code too', async () => {
      const signedIn = await member('recovery-deleted@kangwon.ac.kr');
      const email = 'deleted-new@example.com';
      await register(signedIn.accessToken, 'deleted-old@example.com');
      await requestCode(signedIn.accessToken, { email }).expect(200, { success: true });
      const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);
      await remove(signedIn.accessToken).expect(200, { success: true });

      const refused = await save(signedIn.accessToken, email, code).expect(200);

      expect(refused.body).toMatchObject({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      });
      expect(await suite.prisma.userRecoveryEmail.count()).toBe(0);
    });

    // The deletion drops the codes it sees, and a code being written at that moment stays.
    it('registers nothing when the address being changed was deleted meanwhile, until the member agrees again', async () => {
      const signedIn = await member('recovery-gone@kangwon.ac.kr');
      const email = 'gone-new@example.com';
      await register(signedIn.accessToken, 'gone-old@example.com');
      await requestCode(signedIn.accessToken, { email }).expect(200, { success: true });
      const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);
      await suite.prisma.userRecoveryEmail.delete({ where: { userId: signedIn.id } });

      const refused = await save(signedIn.accessToken, email, code).expect(200);

      expect(recoveryEmailSaveResponseSchema.parse(refused.body)).toMatchObject({
        success: false,
        code: 'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED',
      });
      expect(await suite.prisma.userRecoveryEmail.count()).toBe(0);

      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      expect(await register(signedIn.accessToken, email)).toEqual({
        success: true,
        email,
        replaced: false,
      });
    });

    // The API that ran before this one sends its codes without the mark, and one can come back to this API.
    it('asks for the consent again when the code of a first address does not carry it', async () => {
      const signedIn = await member('recovery-unmarked@kangwon.ac.kr');
      const email = 'unmarked-backup@example.com';
      await requestCode(signedIn.accessToken, { email, consent: true }).expect(200, {
        success: true,
      });
      const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);
      await suite.prisma.verificationCode.updateMany({
        where: { subjectKey: subjectKeyOf(email) },
        data: { recoveryEmailConsent: false },
      });

      const refused = await save(signedIn.accessToken, email, code).expect(200);

      expect(refused.body).toMatchObject({ code: 'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED' });
      expect(await suite.prisma.userRecoveryEmail.count()).toBe(0);
    });

    it("tells a member another account holds the address only after that address's code is right", async () => {
      const holder = await member('recovery-holder@kangwon.ac.kr');
      const other = await member('recovery-other@kangwon.ac.kr');
      const email = 'shared-backup@example.com';
      await register(holder.accessToken, email);
      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);

      await requestCode(other.accessToken, { email, consent: true }).expect(200, { success: true });
      const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);
      const refused = await save(other.accessToken, email, code).expect(200);

      expect(refused.body).toMatchObject({ success: false, code: 'AUTH_RECOVERY_EMAIL_IN_USE' });
      expect(await suite.prisma.userRecoveryEmail.findMany({ select: { userId: true } })).toEqual([
        { userId: holder.id },
      ]);
    });

    it("refuses a code issued for another member's request", async () => {
      const asker = await member('recovery-asker@kangwon.ac.kr');
      const other = await member('recovery-taker@kangwon.ac.kr');
      const email = 'bound-backup@example.com';
      await requestCode(asker.accessToken, { email, consent: true }).expect(200, { success: true });
      const code = await auth.takeIssuedCode('RECOVERY_EMAIL', email);

      const refused = await save(other.accessToken, email, code).expect(200);

      expect(refused.body).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });
      expect(await suite.prisma.userRecoveryEmail.count()).toBe(0);
    });

    it('limits code requests for one address (429)', async () => {
      const signedIn = await member('recovery-throttle@kangwon.ac.kr');
      const email = 'throttle-backup@example.com';
      await requestCode(signedIn.accessToken, { email, consent: true }).expect(200);

      const limited = await requestCode(signedIn.accessToken, { email, consent: true }).expect(429);

      expect(limited.body).toMatchObject({ code: 'AUTH_CODE_REQUEST_THROTTLED' });
    });
  });

  describe('member and network limits (AU-R162) and the same find-email limit (AU-R160)', () => {
    it('answers the sixth code request of one member in ten minutes with 429', async () => {
      const signedIn = await member('recovery-network-code@kangwon.ac.kr');
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await requestCode(signedIn.accessToken, {
          email: `network-code-${attempt}@example.com`,
          consent: true,
        }).expect(200, { success: true });
      }

      const limited = await requestCode(signedIn.accessToken, {
        email: 'network-code-6@example.com',
        consent: true,
      }).expect(429);

      expect(limited.body).not.toMatchObject({ code: 'AUTH_CODE_REQUEST_THROTTLED' });
      expect(await addressRecords('network-code-6@example.com')).toEqual({
        codes: 0,
        requestLogs: 0,
      });
    });

    it('answers the sixth save of one member in a minute with 429', async () => {
      const signedIn = await member('recovery-network-save@kangwon.ac.kr');
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await save(signedIn.accessToken, 'network-save@example.com', '000000').expect(200);
      }

      await save(signedIn.accessToken, 'network-save@example.com', '000000').expect(429);
    });

    it('keeps the code request and save limits of one member from another on the same network', async () => {
      const limited = await member('recovery-limit-first@kangwon.ac.kr');
      const other = await member('recovery-limit-second@kangwon.ac.kr');
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await requestCode(limited.accessToken, {
          email: `member-code-${attempt}@example.com`,
          consent: true,
        }).expect(200);
        await save(limited.accessToken, 'member-save@example.com', '000000').expect(200);
      }
      await requestCode(limited.accessToken, {
        email: 'member-code-6@example.com',
        consent: true,
      }).expect(429);
      await save(limited.accessToken, 'member-save@example.com', '000000').expect(429);

      await requestCode(other.accessToken, {
        email: 'member-code-other@example.com',
        consent: true,
      }).expect(200, { success: true });
      await save(other.accessToken, 'member-save@example.com', '000000').expect(200);
    });

    it('answers the sixth find-email check in a minute from one network with 429', async () => {
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await findVerify('network-find@example.com', '000000').expect(200);
      }

      await findVerify('network-find@example.com', '000000').expect(429);
    });

    it('limits find-email code requests for a registered and an unregistered address alike', async () => {
      const signedIn = await member('find-limit-owner@kangwon.ac.kr');
      const registeredEmail = 'find-limit-backup@example.com';
      await register(signedIn.accessToken, registeredEmail);
      const unregisteredEmail = 'find-limit-nobody@example.com';

      const answers: { code: unknown; keys: string[] }[] = [];
      for (const email of [registeredEmail, unregisteredEmail]) {
        await findCode(email).expect(200, { success: true });
        const limited = await findCode(email).expect(429);
        const body = limited.body as Record<string, unknown>;
        answers.push({ code: body.code, keys: Object.keys(body).sort() });
      }

      const [registered, unregistered] = answers;
      expect(registered?.code).toBe('AUTH_CODE_REQUEST_THROTTLED');
      expect(unregistered).toEqual(registered);
      expect(await addressRecords(unregisteredEmail)).toEqual({ codes: 0, requestLogs: 1 });
    });
  });

  describe('deleting', () => {
    it('reads NONE afterwards and leaves no find-email code to that address', async () => {
      const signedIn = await member('recovery-delete@kangwon.ac.kr');
      const email = 'delete-backup@example.com';
      await register(signedIn.accessToken, email);

      await remove(signedIn.accessToken).expect(200, { success: true });

      await readStatus(signedIn.accessToken).expect(200, { status: 'NONE' });
      expect(await addressRecords(email)).toEqual({ codes: 0, requestLogs: 0 });
      await findCode(email).expect(200, { success: true });
      expect(await mailCount('FIND_EMAIL_VERIFICATION')).toBe(0);
      // Deleting again answers the same.
      await remove(signedIn.accessToken).expect(200, { success: true });
    });

    it('goes with the withdrawal transaction, with the records kept under the address', async () => {
      const email = 'withdraw-backup@example.com';
      const signedIn = await member('recovery-withdraw@kangwon.ac.kr');
      await register(signedIn.accessToken, email);
      await findCode(email).expect(200, { success: true });

      await request(auth.server())
        .post('/api/users/me/delete')
        .set('Authorization', bearer(signedIn.accessToken))
        .send({ password: SESSION_PASSWORD })
        .expect(201);

      expect(await suite.prisma.userRecoveryEmail.count()).toBe(0);
      expect(await addressRecords(email)).toEqual({ codes: 0, requestLogs: 0 });
    });
  });

  describe('finding the login email', () => {
    it('answers a registered and an unregistered address the same and mails only the registered one', async () => {
      const signedIn = await member('find-owner@kangwon.ac.kr');
      const email = 'find-backup@example.com';
      await register(signedIn.accessToken, email);

      const startedUnregistered = Date.now();
      const unregistered = await findCode('nobody-backup@example.com').expect(200);
      const unregisteredMs = Date.now() - startedUnregistered;
      const startedRegistered = Date.now();
      const registered = await findCode(email).expect(200);
      const registeredMs = Date.now() - startedRegistered;

      expect(unregistered.body).toEqual(registered.body);
      expect(registered.body).toEqual({ success: true });
      for (const elapsed of [unregisteredMs, registeredMs]) {
        expect(elapsed).toBeGreaterThanOrEqual(AUTH_CODE_REQUEST_MIN_RESPONSE_MILLISECONDS - 5);
      }
      expect(await mailCount('FIND_EMAIL_VERIFICATION')).toBe(1);
    });

    it('shows the login email for the right code and one failure otherwise', async () => {
      const signedIn = await member('find-verify@kangwon.ac.kr');
      const email = 'verify-backup@example.com';
      await register(signedIn.accessToken, email);
      await findCode(email).expect(200);
      const code = await auth.takeIssuedCode('FIND_EMAIL', email);
      const wrong = code === '000000' ? '111111' : '000000';

      const wrongCode = await findVerify(email, wrong).expect(200);
      const unregistered = await findVerify('nobody-verify@example.com', code).expect(200);
      expect(findEmailVerifyResponseSchema.parse(wrongCode.body)).toEqual(
        findEmailVerifyResponseSchema.parse(unregistered.body),
      );
      expect(wrongCode.body).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });

      const found = await findVerify(email, code).expect(200);
      expect(findEmailVerifyResponseSchema.parse(found.body)).toEqual({
        success: true,
        loginEmail: 'find-verify@kangwon.ac.kr',
      });
      await findVerify(email, code)
        .expect(200)
        .expect((response) => {
          expect(response.body).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });
        });
    });
  });

  describe('who may use the routes', () => {
    it.each([
      ['get', '/auth/recovery-email', undefined],
      ['post', '/auth/recovery-email/code', { email: 'a-backup@example.com', consent: true }],
      ['post', '/auth/recovery-email', { email: 'a-backup@example.com', code: '123456' }],
      ['delete', '/auth/recovery-email', undefined],
    ] as const)('refuses %s %s without a signed-in session', async (verb, path, body) => {
      const call = request(auth.server())[verb](path);
      await (body ? call.send(body) : call).expect(401);
    });

    it.each(['SYNTHETIC_UNATTENDED', 'SYNTHETIC_OWNER_CHECK'] as const)(
      'refuses the member routes to a %s account and sends it no code',
      async (kind) => {
        const email = `recovery-${kind.toLowerCase().replaceAll('_', '-')}@kangwon.ac.kr`;
        const account = await sessions.createAccount(email);
        expect(
          await auth.adminQuery(
            `UPDATE "UserAccount" SET "kind" = $2::"UserAccountKind" WHERE "id" = $1`,
            [account.id, kind],
          ),
        ).toBe(1);
        const signedIn = await sessions.signIn(email);

        for (const response of [
          await readStatus(signedIn.accessToken),
          await requestCode(signedIn.accessToken, {
            email: 'synthetic-backup@example.com',
            consent: true,
          }),
          await save(signedIn.accessToken, 'synthetic-backup@example.com', '123456'),
          await remove(signedIn.accessToken),
        ]) {
          expect(response.status, JSON.stringify(response.body)).toBe(403);
        }
        expect(await mailCount('RECOVERY_EMAIL_VERIFICATION')).toBe(0);
      },
    );
  });
});
