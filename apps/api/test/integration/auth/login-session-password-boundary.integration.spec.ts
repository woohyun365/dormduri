import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_VERIFICATION_GRANT_HEADER } from '@repo/account-contract';
import { ChangePasswordAdmissionService } from '../../../src/auth/credentials/change-password-admission.service.js';
import { AuthPasswordHashPolicy } from '../../../src/auth/credentials/password-hashing/auth-password-hash.adapter.js';
import { PasswordHashCapacityUnavailableError } from '../../../src/auth/credentials/password-hashing/password-hash-admission.service.js';
import {
  hashPassword,
  verifyPasswordHash,
} from '../../../src/auth/credentials/password-hashing/password-hash.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import {
  applyCodeRequestEnv,
  createAuthHttpBoundary,
  readProductionCodeRequestDefaults,
  retryAfterHeader,
  type CodeRequestDefaults,
} from './auth-http-boundary.fixture.js';

const PASSWORD = 'Boundary2468';
const NEW_PASSWORD = 'Changed13579';

// Login, session and password boundaries through the HTTP routes with the production code request limits.
describe('Login, session and password HTTP boundaries', () => {
  let production: CodeRequestDefaults;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    production = await readProductionCodeRequestDefaults();
    restoreEnv = applyCodeRequestEnv(production);
  });
  afterAll(() => restoreEnv?.());

  const suite = useIntegrationTestSuite('auth_login_password_boundary');
  const auth = createAuthHttpBoundary(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  async function createAccount(
    email: string,
    options: { deleted?: boolean; unverified?: boolean; withoutDisplayIdentity?: boolean } = {},
  ) {
    const now = await suite.prisma.getDatabaseNow();
    const nickname = `계정${String.fromCharCode(0xac00 + (await suite.prisma.userAccount.count()))}`;
    return suite.prisma.userAccount.create({
      data: {
        email,
        emailNormalized: email,
        emailVerifiedAt: options.unverified ? null : now,
        deletedAt: options.deleted ? now : null,
        ...(options.withoutDisplayIdentity
          ? {}
          : { displayIdentity: { create: { nickname, nicknameNormalized: nickname } } }),
        passwordCredential: { create: { passwordHash: await hashPassword(PASSWORD) } },
        profileBasics: { create: { gender: 'F', campus: 'CHUNCHEON' } },
      },
    });
  }

  function login(email: string, password: string, rememberMe = false) {
    return request(auth.server()).post('/auth/login').send({ email, password, rememberMe });
  }

  function currentSession(accessToken: string) {
    return request(auth.server())
      .get('/auth/session')
      .set('Authorization', `Bearer ${accessToken}`);
  }

  function renew(renewalToken: string) {
    return request(auth.server()).post('/auth/renew-session').send({ renewalToken });
  }

  function changePassword(accessToken: string, currentPassword: string, newPassword: string) {
    return request(auth.server())
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword, newPassword });
  }

  async function signIn(email: string, rememberMe = false) {
    const response = await login(email, PASSWORD, rememberMe).expect(200);
    const body = response.body as { success: boolean; accessToken: string; renewalToken: string };
    expect(body.success, JSON.stringify(body)).toBe(true);
    return body;
  }

  async function obtainResetGrant(email: string): Promise<string> {
    await auth.sendCode('RESET_PASSWORD', email).expect(201, { success: true });
    const code = await auth.takeIssuedCode('RESET_PASSWORD', email);
    const verified = await auth.verifyCode('RESET_PASSWORD', email, code).expect(201);
    const body = verified.body as { success: boolean; resetGrant?: string };
    if (!body.success || !body.resetGrant) {
      throw new Error(`reset code verification failed: ${JSON.stringify(body)}`);
    }
    return body.resetGrant;
  }

  function resetPassword(grant: string, newPassword: string) {
    return request(auth.server())
      .post('/auth/reset-password')
      .set(AUTH_VERIFICATION_GRANT_HEADER, grant)
      .send({ newPassword });
  }

  async function passwordIs(email: string, password: string) {
    const credential = await suite.prisma.userPasswordCredential.findFirstOrThrow({
      where: { user: { emailNormalized: email } },
    });
    return verifyPasswordHash(credential.passwordHash, password);
  }

  async function sessionsOf(email: string) {
    const user = await suite.prisma.userAccount.findUniqueOrThrow({
      where: { emailNormalized: email },
    });
    return suite.prisma.authSession.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });
  }

  // The metrics registry belongs to the suite's app and counts every case, so cases read increases.
  async function scrapeMetrics() {
    return (await request(auth.server()).get('/internal/metrics').expect(200)).text;
  }

  function metricValue(scrape: string, seriesPrefix: string) {
    const line = scrape.split('\n').find((candidate) => candidate.startsWith(seriesPrefix));
    return line ? Number(line.slice(line.lastIndexOf(' ') + 1)) : 0;
  }

  describe('login failures', () => {
    it('answers a wrong password with the general failure text', async () => {
      await createAccount('wrong-password@kangwon.ac.kr');

      const response = await login('wrong-password@kangwon.ac.kr', 'Wrong13579').expect(200);

      expect(response.body).toEqual({
        success: false,
        code: 'AUTH_INVALID_CREDENTIALS',
        error: '이메일 또는 비밀번호가 올바르지 않습니다.',
        userActionable: true,
      });
    });

    it('answers unknown, deleted and incomplete accounts like a wrong password after a dummy hash check', async () => {
      await createAccount('known@kangwon.ac.kr');
      await createAccount('deleted@kangwon.ac.kr', { deleted: true });
      await createAccount('incomplete@kangwon.ac.kr', { withoutDisplayIdentity: true });
      const wrongPassword = (await login('known@kangwon.ac.kr', 'Wrong13579').expect(200))
        .body as unknown;
      const policy = suite.app.get(AuthPasswordHashPolicy);
      const dummyCheck = vi.spyOn(policy, 'verifyUnavailableLogin');

      try {
        for (const email of [
          'nobody@kangwon.ac.kr',
          'deleted@kangwon.ac.kr',
          'incomplete@kangwon.ac.kr',
        ]) {
          const response = await login(email, PASSWORD).expect(200);
          expect(response.body, email).toEqual(wrongPassword);
        }
        expect(dummyCheck).toHaveBeenCalledTimes(3);
      } finally {
        dummyCheck.mockRestore();
      }
    });

    it('locks the account for 5 minutes on the fifth wrong password in a row', async () => {
      const email = 'lock@kangwon.ac.kr';
      await createAccount(email);

      const codes: string[] = [];
      let fifth: request.Response | null = null;
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        fifth = await login(email, 'Wrong13579').expect(200);
        codes.push((fifth.body as { code: string }).code);
      }

      expect(codes).toEqual([
        'AUTH_INVALID_CREDENTIALS',
        'AUTH_INVALID_CREDENTIALS',
        'AUTH_INVALID_CREDENTIALS',
        'AUTH_INVALID_CREDENTIALS',
        'AUTH_LOGIN_LOCKED',
      ]);
      expect(fifth?.body).toMatchObject({ success: false, locked: true, remainingSeconds: 300 });
    });

    it('keeps a locked account locked for the right password and opens it after 5 minutes', async () => {
      const email = 'locked-right-password@kangwon.ac.kr';
      await createAccount(email);
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await login(email, 'Wrong13579').expect(200);
      }

      const locked = await login(email, PASSWORD).expect(200);
      expect(locked.body).toMatchObject({ code: 'AUTH_LOGIN_LOCKED', locked: true });
      const remaining = (locked.body as { remainingSeconds: number }).remainingSeconds;
      expect(remaining).toBeGreaterThan(0);
      expect(remaining).toBeLessThanOrEqual(300);
      expect(await sessionsOf(email)).toEqual([]);

      await auth.adminQuery(
        `UPDATE "LoginAttempt" SET "lockedUntil" = now() - interval '1 second' WHERE "emailNormalized" = $1`,
        [email],
      );
      await signIn(email);
      expect(await sessionsOf(email)).toHaveLength(1);
    });

    it('limits logins per IP apart from account locks and keeps counting through successes', async () => {
      const locked = 'ip-locked@kangwon.ac.kr';
      await createAccount(locked);
      const users = Array.from({ length: 20 }, (_, index) => `ip-user-${index}@kangwon.ac.kr`);
      for (const email of users) {
        await createAccount(email);
      }

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await login(locked, 'Wrong13579').expect(200);
      }
      // Twenty other people behind the same IP still sign in while one account is locked.
      for (const email of users) {
        await signIn(email);
      }
      // Successful logins do not clear the IP count: logins 26 to 30 pass and the 31st is limited.
      for (let attempt = 26; attempt <= 30; attempt += 1) {
        await signIn(users[0]!);
      }
      const limited = await login(users[1]!, PASSWORD).expect(429);
      expect(retryAfterHeader(limited)).toBeGreaterThan(0);
      expect(retryAfterHeader(limited)).toBeLessThanOrEqual(60);
      expect(limited.body).toMatchObject({
        success: false,
        code: 'TOO_MANY_REQUESTS',
        retryAfterSeconds: retryAfterHeader(limited),
      });

      // The IP limit records no account failure, and the account lock is its own count.
      expect(
        await suite.prisma.loginAttempt.findUnique({ where: { emailNormalized: users[1]! } }),
      ).toBeNull();
      auth.resetThrottles();
      await signIn(users[1]!);
      expect((await login(locked, PASSWORD).expect(200)).body).toMatchObject({
        code: 'AUTH_LOGIN_LOCKED',
      });
    });

    it('answers password hash capacity exhaustion on login with 503 and Retry-After', async () => {
      const email = 'login-capacity@kangwon.ac.kr';
      await createAccount(email);
      const policy = suite.app.get(AuthPasswordHashPolicy);
      const verify = vi
        .spyOn(policy, 'verifyLoginPassword')
        .mockRejectedValueOnce(new PasswordHashCapacityUnavailableError(9));

      try {
        const response = await login(email, PASSWORD).expect(503);
        expect(response.headers['retry-after']).toBe('9');
        expect(response.body).toMatchObject({
          success: false,
          code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
          retryAfterSeconds: 9,
        });
      } finally {
        verify.mockRestore();
      }
      expect(
        await suite.prisma.loginAttempt.findUnique({ where: { emailNormalized: email } }),
      ).toBeNull();
      expect(await sessionsOf(email)).toEqual([]);
    });
  });

  describe('session lifetime and token shape', () => {
    it.each([
      { rememberMe: false, lifetimeSeconds: 24 * 60 * 60 },
      { rememberMe: true, lifetimeSeconds: 7 * 24 * 60 * 60 },
    ])(
      'ends a session at its absolute expiry (remember me $rememberMe) even after renewals',
      async ({ rememberMe, lifetimeSeconds }) => {
        const email = `absolute-${String(rememberMe)}@kangwon.ac.kr`;
        await createAccount(email);
        const first = await signIn(email, rememberMe);
        const [created] = await sessionsOf(email);
        // createdAt is the database default and expiresAt the issue time plus the lifetime, so allow the
        // gap between the two clocks.
        const lifetime = created!.expiresAt.getTime() - created!.createdAt.getTime();
        expect(Math.abs(lifetime - lifetimeSeconds * 1000)).toBeLessThan(1000);

        const renewed = await renew(first.renewalToken).expect(200);
        const renewedBody = renewed.body as { accessToken: string; renewalToken: string };
        const [afterRenewal] = await sessionsOf(email);
        expect(afterRenewal!.expiresAt).toEqual(created!.expiresAt);

        await auth.adminQuery(
          `UPDATE "AuthSession" SET "expiresAt" = now() - interval '1 second' WHERE "id" = $1`,
          [created!.id],
        );
        expect((await currentSession(renewedBody.accessToken).expect(200)).body).toEqual({
          authenticated: false,
          reason: 'SESSION_EXPIRED',
        });
        expect((await renew(renewedBody.renewalToken).expect(200)).body).toMatchObject({
          success: false,
          code: 'AUTH_SESSION_RENEWAL_REQUIRED',
        });
      },
    );

    it('rejects JWT-shaped and malformed access tokens and recovers with the renewal token', async () => {
      const email = 'token-shape@kangwon.ac.kr';
      await createAccount(email);
      const signedIn = await signIn(email);

      for (const token of [
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl',
        'not-an-opaque-token',
      ]) {
        expect((await currentSession(token).expect(200)).body, token).toEqual({
          authenticated: false,
          reason: 'MALFORMED_TOKEN',
        });
        await request(auth.server())
          .get('/api/users/me')
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
      }

      const renewed = await renew(signedIn.renewalToken).expect(200);
      const { accessToken } = renewed.body as { accessToken: string };
      expect((await currentSession(accessToken).expect(200)).body).toMatchObject({
        authenticated: true,
      });
    });
  });

  describe('password reset', () => {
    it('answers unknown, deleted and unverified addresses like a registered one and sends no mail', async () => {
      await createAccount('reset-registered@kangwon.ac.kr');
      await createAccount('reset-deleted@kangwon.ac.kr', { deleted: true });
      await createAccount('reset-unverified@kangwon.ac.kr', { unverified: true });

      const registered = await auth
        .sendCode('RESET_PASSWORD', 'reset-registered@kangwon.ac.kr')
        .expect(201);
      for (const email of [
        'reset-nobody@kangwon.ac.kr',
        'reset-deleted@kangwon.ac.kr',
        'reset-unverified@kangwon.ac.kr',
      ]) {
        const response = await auth.sendCode('RESET_PASSWORD', email).expect(201);
        expect(response.body, email).toEqual(registered.body);
        expect(await auth.verificationCodes(email), email).toEqual([]);
      }
      expect(registered.body).toEqual({ success: true });
      expect(await suite.prisma.authMailOutboxEvent.count()).toBe(1);
    });

    it('answers a code check for those addresses like a wrong code', async () => {
      const email = 'reset-wrong-code@kangwon.ac.kr';
      await createAccount(email);
      await createAccount('reset-check-deleted@kangwon.ac.kr', { deleted: true });
      await createAccount('reset-check-unverified@kangwon.ac.kr', { unverified: true });
      await auth.sendCode('RESET_PASSWORD', email).expect(201);
      const code = await auth.takeIssuedCode('RESET_PASSWORD', email);
      const wrongCode = (
        await auth
          .verifyCode('RESET_PASSWORD', email, code === '000000' ? '111111' : '000000')
          .expect(201)
      ).body as unknown;

      for (const other of [
        'reset-check-nobody@kangwon.ac.kr',
        'reset-check-deleted@kangwon.ac.kr',
        'reset-check-unverified@kangwon.ac.kr',
      ]) {
        const response = await auth.verifyCode('RESET_PASSWORD', other, '123456').expect(201);
        expect(response.body, other).toEqual(wrongCode);
      }
      expect(wrongCode).toMatchObject({ success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' });
    });

    it('applies the signup code cooldown and 10 minute limit to reset codes', async () => {
      const email = 'reset-limits@kangwon.ac.kr';
      await createAccount(email);
      await auth.sendCode('RESET_PASSWORD', email).expect(201);

      const cooldown = await auth.sendCode('RESET_PASSWORD', email).expect(429);
      expect(cooldown.body).toMatchObject({ code: 'AUTH_CODE_REQUEST_THROTTLED' });
      expect(retryAfterHeader(cooldown)).toBeLessThanOrEqual(production.cooldownSeconds);

      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      for (let attempt = 2; attempt <= production.backstopLimit; attempt += 1) {
        await auth.sendCode('RESET_PASSWORD', email).expect(201);
        await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      }
      const backstop = await auth.sendCode('RESET_PASSWORD', email).expect(429);
      expect(backstop.body).toMatchObject({
        code: 'AUTH_CODE_REQUEST_THROTTLED',
        retryAfterSeconds: retryAfterHeader(backstop),
      });
      expect(retryAfterHeader(backstop)).toBeGreaterThan(production.cooldownSeconds);
      expect(await auth.verificationCodes(email)).toHaveLength(production.backstopLimit);
    });

    it('treats wrong, voided, expired and replaced reset codes like signup codes', async () => {
      const email = 'reset-codes@kangwon.ac.kr';
      await createAccount(email);
      const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
      const verify = async (code: string) =>
        (await auth.verifyCode('RESET_PASSWORD', email, code).expect(201)).body as {
          success: boolean;
          code?: string;
        };
      const nextCode = async () => {
        await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
        await auth.sendCode('RESET_PASSWORD', email).expect(201);
        return auth.takeIssuedCode('RESET_PASSWORD', email);
      };

      // Wrong, then right.
      let code = await nextCode();
      expect(await verify(wrong(code))).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });
      expect(await verify(code)).toMatchObject({ success: true });

      // Five wrong entries void the code.
      code = await nextCode();
      auth.resetThrottles();
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await verify(wrong(code));
      }
      auth.resetThrottles();
      expect(await verify(code)).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });

      // A code entered after its 10 minutes.
      code = await nextCode();
      await auth.ageVerificationCodes(email, 10 * 60 + 1);
      expect(await verify(code)).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });

      // The code sent before a new one.
      const previous = await nextCode();
      const latest = await nextCode();
      expect(await verify(previous)).toMatchObject({ code: 'AUTH_VERIFICATION_CODE_INVALID' });
      expect(await verify(latest)).toMatchObject({ success: true });
    });

    it('rejects a reset to the current password and keeps the grant for another password', async () => {
      const email = 'reset-same@kangwon.ac.kr';
      await createAccount(email);
      const grant = await obtainResetGrant(email);

      const same = await resetPassword(grant, PASSWORD).expect(201);
      expect(same.body).toMatchObject({ success: false, code: 'AUTH_PASSWORD_UNCHANGED' });

      await resetPassword(grant, NEW_PASSWORD).expect(201, { success: true });
      expect(await passwordIs(email, NEW_PASSWORD)).toBe(true);
    });
  });

  describe('password change', () => {
    it('rejects a wrong current password without locking login or ending the session', async () => {
      const email = 'change-wrong-current@kangwon.ac.kr';
      await createAccount(email);
      const { accessToken } = await signIn(email);

      for (let attempt = 1; attempt <= 6; attempt += 1) {
        const response = await changePassword(accessToken, 'Wrong13579', NEW_PASSWORD).expect(200);
        expect(response.body).toMatchObject({ code: 'AUTH_CURRENT_PASSWORD_INVALID' });
      }

      expect(
        await suite.prisma.loginAttempt.findUnique({ where: { emailNormalized: email } }),
      ).toBeNull();
      expect((await currentSession(accessToken).expect(200)).body).toMatchObject({
        authenticated: true,
      });
      await signIn(email);
    });

    it('rejects the current password again and a password the policy refuses', async () => {
      const email = 'change-policy@kangwon.ac.kr';
      await createAccount(email);
      const { accessToken } = await signIn(email);

      expect(
        (await changePassword(accessToken, PASSWORD, PASSWORD).expect(200)).body,
      ).toMatchObject({
        code: 'AUTH_PASSWORD_UNCHANGED',
      });
      expect((await changePassword(accessToken, PASSWORD, 'short').expect(200)).body).toMatchObject(
        {
          code: 'AUTH_PASSWORD_POLICY_VIOLATION',
          fieldErrors: { newPassword: expect.any(String) as unknown },
        },
      );
      expect(await passwordIs(email, PASSWORD)).toBe(true);
    });

    it('answers the 11th change in 10 minutes on one session with 429', async () => {
      const email = 'change-limit@kangwon.ac.kr';
      await createAccount(email);
      const { accessToken } = await signIn(email);
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        await changePassword(accessToken, 'Wrong13579', NEW_PASSWORD).expect(200);
      }

      const limited = await changePassword(accessToken, PASSWORD, NEW_PASSWORD).expect(429);

      expect(limited.body).toMatchObject({
        code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
        retryAfterSeconds: retryAfterHeader(limited),
      });
      expect(retryAfterHeader(limited)).toBeGreaterThan(0);
      expect(retryAfterHeader(limited)).toBeLessThanOrEqual(600);
      expect(await passwordIs(email, PASSWORD)).toBe(true);
    });

    it.each(['revoked', 'expired'] as const)(
      'asks to sign in again when the session is %s while the change runs',
      async (state) => {
        const email = `change-${state}@kangwon.ac.kr`;
        await createAccount(email);
        const { accessToken } = await signIn(email);
        const [session] = await sessionsOf(email);
        const admission = suite.app.get(ChangePasswordAdmissionService);
        const consume = admission.consume.bind(admission);
        // The request passed the session guard; the session ends before the command reads it again.
        const spy = vi.spyOn(admission, 'consume').mockImplementationOnce(async (...args) => {
          const result = await consume(...args);
          await auth.adminQuery(
            state === 'revoked'
              ? `UPDATE "AuthSession" SET "revokedAt" = now() WHERE "id" = $1`
              : `UPDATE "AuthSession" SET "expiresAt" = now() - interval '1 second' WHERE "id" = $1`,
            [session!.id],
          );
          return result;
        });

        try {
          const response = await changePassword(accessToken, PASSWORD, NEW_PASSWORD).expect(200);
          expect(response.body).toMatchObject({
            success: false,
            code: 'AUTH_REAUTHENTICATION_REQUIRED',
          });
        } finally {
          spy.mockRestore();
        }
        expect(await passwordIs(email, PASSWORD)).toBe(true);
      },
    );
  });

  it('records reset and change without the raw address, passwords or code and counts them', async () => {
    const email = 'audit-trail@kangwon.ac.kr';
    await createAccount(email);
    const before = await scrapeMetrics();
    await auth.sendCode('RESET_PASSWORD', email).expect(201);
    const code = await auth.takeIssuedCode('RESET_PASSWORD', email);
    const verified = await auth.verifyCode('RESET_PASSWORD', email, code).expect(201);
    const { resetGrant } = verified.body as { resetGrant: string };
    await resetPassword(resetGrant, NEW_PASSWORD).expect(201, { success: true });
    const signedIn = await login(email, NEW_PASSWORD).expect(200);
    const { accessToken } = signedIn.body as { accessToken: string };
    await changePassword(accessToken, NEW_PASSWORD, PASSWORD).expect(200);

    const events = await suite.prisma.authSecurityEvent.findMany();
    const types = new Set(events.map((event) => event.type));
    for (const type of ['PASSWORD_RESET_SUCCEEDED', 'CHANGE_PASSWORD_SUCCEEDED'] as const) {
      expect(types, type).toContain(type);
    }
    const stored = JSON.stringify(events);
    for (const secret of [email, PASSWORD, NEW_PASSWORD, code, resetGrant, accessToken]) {
      expect(stored).not.toContain(secret);
    }
    expect(events.find((event) => event.type === 'PASSWORD_RESET_SUCCEEDED')?.emailHash).toMatch(
      /\S/u,
    );

    const after = await scrapeMetrics();
    const increase = (series: string) => metricValue(after, series) - metricValue(before, series);
    expect(
      increase(
        'api_auth_credential_transitions_total{operation="reset_password",outcome="committed"',
      ),
    ).toBe(1);
    expect(
      increase(
        'api_auth_credential_transitions_total{operation="change_password",outcome="committed"',
      ),
    ).toBe(1);
    expect(
      increase(
        'api_auth_sensitive_mutations_total{operation="change_password",outcome="committed"',
      ),
    ).toBe(1);
    expect(
      increase(
        'api_auth_verification_operations_total{operation="verify",outcome="accepted",scope="reset_password"',
      ),
    ).toBe(1);
    const scrape = after;
    expect(scrape).not.toContain(email);
  });
});
