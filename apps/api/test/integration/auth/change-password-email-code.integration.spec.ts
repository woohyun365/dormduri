import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_VERIFICATION_GRANT_HEADER,
  changePasswordWithEmailCodeResponseSchema,
  verifyChangePasswordCodeTransportResponseSchema,
} from '@repo/account-contract';
import { verifyPasswordHash } from '#user/auth/credentials/password-hashing/password-hash.js';
import { AuthMailOutboxWriter } from '#user/auth/mail/auth-mail-outbox-writer.service.js';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  applyCodeRequestEnv,
  createAuthHttpBoundary,
  readProductionCodeRequestDefaults,
  retryAfterHeader,
  type CodeRequestDefaults,
} from './auth-http-boundary.fixture.js';
import {
  createSessionHttp,
  SESSION_PASSWORD,
  USER_AGENTS,
  type SignedIn,
} from './session-http.fixture.js';

const NEW_PASSWORD = 'Changed13579';

// The email-code password change (authentication AU-R157) through the HTTP routes with
// the production code request limits: a signed-in member asks for a code at their own address, trades it for a change
// grant and changes the password with the grant instead of the current password.
describe('Email-code password change HTTP boundary', () => {
  let production: CodeRequestDefaults;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    production = await readProductionCodeRequestDefaults();
    restoreEnv = applyCodeRequestEnv(production);
  });
  afterAll(() => restoreEnv?.());

  const suite = useIntegrationTestSuite('auth_change_pw_email_code');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  function sendCode(accessToken: string) {
    return request(auth.server())
      .post('/auth/send-change-password-code')
      .set('Authorization', `Bearer ${accessToken}`);
  }

  function verifyCode(accessToken: string, code: string) {
    return request(auth.server())
      .post('/auth/verify-change-password-code')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code });
  }

  function changeWithGrant(accessToken: string, grant: string | null, newPassword = NEW_PASSWORD) {
    const call = request(auth.server())
      .post('/auth/change-password/email-code')
      .set('Authorization', `Bearer ${accessToken}`);
    return (grant ? call.set(AUTH_VERIFICATION_GRANT_HEADER, grant) : call).send({ newPassword });
  }

  function changeWithCurrent(accessToken: string, currentPassword: string) {
    return request(auth.server())
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ currentPassword, newPassword: NEW_PASSWORD });
  }

  async function obtainChangeGrant(email: string, accessToken: string): Promise<string> {
    await sendCode(accessToken).expect(200, { success: true });
    const code = await auth.takeIssuedCode('CHANGE_PASSWORD', email);
    const verified = await verifyCode(accessToken, code).expect(200);
    const body = verifyChangePasswordCodeTransportResponseSchema.parse(verified.body);
    if (!body.success || !body.changePasswordGrant) {
      throw new Error(`change code verification failed: ${JSON.stringify(body)}`);
    }
    return body.changePasswordGrant;
  }

  async function obtainResetGrant(email: string): Promise<string> {
    await auth.sendCode('RESET_PASSWORD', email).expect(201, { success: true });
    const code = await auth.takeIssuedCode('RESET_PASSWORD', email);
    const verified = await auth.verifyCode('RESET_PASSWORD', email, code).expect(201);
    return (verified.body as { resetGrant: string }).resetGrant;
  }

  async function passwordIs(email: string, password: string) {
    const credential = await suite.prisma.userPasswordCredential.findFirstOrThrow({
      where: { user: { emailNormalized: email } },
    });
    return verifyPasswordHash(credential.passwordHash, password);
  }

  async function activeSessionIds(userId: string) {
    const rows = await suite.prisma.authSession.findMany({
      where: { userId, revokedAt: null },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(({ id }) => id);
  }

  // The metrics registry belongs to the suite's app and counts every case, so cases read increases.
  async function scrapeMetrics() {
    return (await request(auth.server()).get('/internal/metrics').expect(200)).text;
  }

  function counterValue(scrape: string, name: string, labels: Record<string, string>) {
    const line = scrape
      .split('\n')
      .find(
        (candidate) =>
          candidate.startsWith(`${name}{`) &&
          Object.entries(labels).every(([key, value]) => candidate.includes(`${key}="${value}"`)),
      );
    return line ? Number(line.slice(line.lastIndexOf(' ') + 1)) : 0;
  }

  /** The member's password, sessions and grants are as they were: what a refused change must leave. */
  async function expectNothingChanged(email: string, userId: string, sessionIds: string[]) {
    expect(await passwordIs(email, SESSION_PASSWORD)).toBe(true);
    expect(await activeSessionIds(userId)).toEqual(sessionIds);
    expect(
      await suite.prisma.authMailOutboxEvent.count({ where: { mailKind: 'PASSWORD_CHANGED' } }),
    ).toBe(0);
  }

  describe('a member who does not know the current password', () => {
    it('changes it with a code from their own address, keeps this device and signs the others out', async () => {
      const email = 'change-code-member@kangwon.ac.kr';
      const account = await sessions.createAccount(email);
      const other = await sessions.signIn(email, { userAgent: USER_AGENTS.safariIphone });
      const here = await sessions.signIn(email, { userAgent: USER_AGENTS.chromeMac });
      // Two wrong sign-ins before: the email-code change does not clear them (AU-R157).
      await request(auth.server())
        .post('/auth/login')
        .send({ email, password: 'Wrong13579' })
        .expect(200);
      await request(auth.server())
        .post('/auth/login')
        .send({ email, password: 'Wrong13579' })
        .expect(200);
      const before = await scrapeMetrics();

      await sendCode(here.accessToken).expect(200, { success: true });
      const codeMail = await suite.prisma.authMailOutboxEvent.findFirstOrThrow({
        where: { mailKind: 'PASSWORD_CHANGE_VERIFICATION' },
      });
      // Like the signup and reset code mails, the code mail is bound to the address, not to an account row.
      expect(codeMail).toMatchObject({ targetUserId: null, purpose: 'CHANGE_PASSWORD' });
      const code = await auth.takeIssuedCode('CHANGE_PASSWORD', email);
      const verified = await verifyCode(here.accessToken, code).expect(200);
      const grantBody = verifyChangePasswordCodeTransportResponseSchema.parse(verified.body);
      expect(grantBody).toMatchObject({ success: true, grantExpiresInSeconds: 900 });
      const grant = (grantBody as { changePasswordGrant: string }).changePasswordGrant;

      const changed = await changeWithGrant(here.accessToken, grant).expect(200);

      const body = changePasswordWithEmailCodeResponseSchema.parse(changed.body);
      expect(body).toMatchObject({ success: true, rememberMe: false });
      const replacement = body as { accessToken: string; renewalToken: string };
      expect(changed.headers['set-cookie']).toBeUndefined();
      expect(await passwordIs(email, NEW_PASSWORD)).toBe(true);
      expect(await sessions.sessionState(replacement.accessToken)).toBe('authenticated');
      expect(await sessions.sessionState(here.accessToken)).toBe('SESSION_REVOKED');
      expect(await sessions.sessionState(other.accessToken)).toBe('SESSION_REVOKED');
      expect(await activeSessionIds(account.id)).toEqual([replacement.accessToken.split('.')[1]]);
      expect(
        await suite.prisma.authMailOutboxEvent.count({
          where: { mailKind: 'PASSWORD_CHANGED', targetUserId: account.id },
        }),
      ).toBe(1);
      expect(
        await suite.prisma.loginAttempt.findUniqueOrThrow({ where: { emailNormalized: email } }),
      ).toMatchObject({ failureCount: 2 });

      const events = await suite.prisma.authSecurityEvent.findMany({
        where: {
          targetUserId: account.id,
          type: { in: ['SESSION_REVOKE_ALL', 'CHANGE_PASSWORD_SUCCEEDED'] },
        },
        select: { type: true, metadata: true },
        orderBy: { createdAt: 'asc' },
      });
      expect(events).toEqual([
        {
          type: 'SESSION_REVOKE_ALL',
          metadata: { reason: 'change_password', revokedCount: 2, method: 'email_code' },
        },
        { type: 'CHANGE_PASSWORD_SUCCEEDED', metadata: { method: 'email_code' } },
      ]);
      const stored = JSON.stringify(await suite.prisma.authSecurityEvent.findMany());
      for (const secret of [email, SESSION_PASSWORD, NEW_PASSWORD, code, grant]) {
        expect(stored).not.toContain(secret);
      }

      const after = await scrapeMetrics();
      const increase = (labels: Record<string, string>) =>
        counterValue(after, 'api_auth_journey_steps_total', labels) -
        counterValue(before, 'api_auth_journey_steps_total', labels);
      for (const step of ['code_send', 'code_verify', 'complete']) {
        expect(increase({ flow: 'password_change', step, outcome: 'success' }), step).toBe(1);
      }
      expect(after).not.toContain(email);
    });

    it('works the same for a mobile client with tokens and no cookies', async () => {
      const email = 'change-code-mobile@kangwon.ac.kr';
      await sessions.createAccount(email);
      const mobile = await sessions.signIn(email, {
        userAgent: USER_AGENTS.app,
        clientKind: 'MOBILE',
        rememberMe: true,
      });

      const grant = await obtainChangeGrant(email, mobile.accessToken);
      const changed = await changeWithGrant(mobile.accessToken, grant).expect(200);

      expect(changed.body).toMatchObject({ success: true, rememberMe: true });
      expect(changed.headers['set-cookie']).toBeUndefined();
      expect(await passwordIs(email, NEW_PASSWORD)).toBe(true);
    });

    it('rejects the current password as the new one and keeps the grant for another password', async () => {
      const email = 'change-code-same@kangwon.ac.kr';
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      const grant = await obtainChangeGrant(email, signedIn.accessToken);

      expect(
        (await changeWithGrant(signedIn.accessToken, grant, SESSION_PASSWORD).expect(200)).body,
      ).toMatchObject({ success: false, code: 'AUTH_PASSWORD_UNCHANGED' });
      expect(
        (await changeWithGrant(signedIn.accessToken, grant, 'short').expect(200)).body,
      ).toMatchObject({ success: false, code: 'AUTH_PASSWORD_POLICY_VIOLATION' });
      expect((await changeWithGrant(signedIn.accessToken, grant).expect(200)).body).toMatchObject({
        success: true,
      });
    });
  });

  describe('a grant of another purpose, member or time', () => {
    it('refuses a reset grant here and a change grant on the reset route', async () => {
      const email = 'change-code-purpose@kangwon.ac.kr';
      const account = await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      const resetGrant = await obtainResetGrant(email);
      const changeGrant = await obtainChangeGrant(email, signedIn.accessToken);

      expect(
        (await changeWithGrant(signedIn.accessToken, resetGrant).expect(200)).body,
      ).toMatchObject({ success: false, code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED' });
      expect(
        (
          await request(auth.server())
            .post('/auth/reset-password')
            .set(AUTH_VERIFICATION_GRANT_HEADER, changeGrant)
            .send({ newPassword: NEW_PASSWORD })
            .expect(201)
        ).body,
      ).toMatchObject({ success: false, code: 'AUTH_RESET_RESTART_REQUIRED' });
      await expectNothingChanged(email, account.id, [signedIn.sessionId]);
    });

    it("refuses a grant submitted with another member's session", async () => {
      const ownerEmail = 'change-code-owner@kangwon.ac.kr';
      const strangerEmail = 'change-code-stranger@kangwon.ac.kr';
      await sessions.createAccount(ownerEmail);
      const stranger = await sessions.createAccount(strangerEmail);
      const owner = await sessions.signIn(ownerEmail);
      const strangerSession = await sessions.signIn(strangerEmail);
      const ownerGrant = await obtainChangeGrant(ownerEmail, owner.accessToken);

      expect(
        (await changeWithGrant(strangerSession.accessToken, ownerGrant).expect(200)).body,
      ).toMatchObject({ success: false, code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED' });
      await expectNothingChanged(strangerEmail, stranger.id, [strangerSession.sessionId]);
      expect(await passwordIs(ownerEmail, SESSION_PASSWORD)).toBe(true);
    });

    it('refuses a grant after its 15 minutes, a used grant and a missing grant', async () => {
      const email = 'change-code-stale@kangwon.ac.kr';
      const account = await sessions.createAccount(email);
      const first = await sessions.signIn(email);
      const expired = await obtainChangeGrant(email, first.accessToken);
      await auth.ageVerificationCodes(email, 15 * 60 + 1);
      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);

      expect((await changeWithGrant(first.accessToken, expired).expect(200)).body).toMatchObject({
        code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED',
      });
      expect((await changeWithGrant(first.accessToken, null).expect(200)).body).toMatchObject({
        code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED',
      });
      await expectNothingChanged(email, account.id, [first.sessionId]);

      const used = await obtainChangeGrant(email, first.accessToken);
      const changed = (await changeWithGrant(first.accessToken, used).expect(200)).body as SignedIn;
      expect(
        (await changeWithGrant(changed.accessToken, used, 'Another24680').expect(200)).body,
      ).toMatchObject({ code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED' });
      expect(await passwordIs(email, NEW_PASSWORD)).toBe(true);
    });

    it('lets one of two submissions of the same grant change the password', async () => {
      const email = 'change-code-race@kangwon.ac.kr';
      const account = await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      const grant = await obtainChangeGrant(email, signedIn.accessToken);

      const responses = await Promise.all([
        changeWithGrant(signedIn.accessToken, grant, 'RaceFirst13579'),
        changeWithGrant(signedIn.accessToken, grant, 'RaceSecond2468'),
      ]);

      const bodies = responses.map((response) => {
        expect(response.status).toBe(200);
        return response.body as { success: boolean; code?: string };
      });
      expect(bodies.filter((body) => body.success)).toHaveLength(1);
      expect(['AUTH_CHANGE_PASSWORD_RESTART_REQUIRED', 'AUTH_REAUTHENTICATION_REQUIRED']).toContain(
        bodies.find((body) => !body.success)?.code,
      );
      expect(
        await suite.prisma.authMailOutboxEvent.count({
          where: { mailKind: 'PASSWORD_CHANGED', targetUserId: account.id },
        }),
      ).toBe(1);
      expect(
        (await passwordIs(email, 'RaceFirst13579')) !== (await passwordIs(email, 'RaceSecond2468')),
      ).toBe(true);
    });

    it('keeps the current-password route as it is: it takes no grant in place of the password', async () => {
      const email = 'change-code-current-route@kangwon.ac.kr';
      const account = await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      const grant = await obtainChangeGrant(email, signedIn.accessToken);

      const response = await request(auth.server())
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${signedIn.accessToken}`)
        .set(AUTH_VERIFICATION_GRANT_HEADER, grant)
        .send({ newPassword: NEW_PASSWORD })
        .expect(400);

      expect(response.body).toMatchObject({ code: 'INVALID_REQUEST_BODY' });
      await expectNothingChanged(email, account.id, [signedIn.sessionId]);
      expect((await changeWithGrant(signedIn.accessToken, grant).expect(200)).body).toMatchObject({
        success: true,
      });
    });
  });

  describe('change code limits and wrong codes', () => {
    it('applies the reset code cooldown and 10 minute limit to change codes', async () => {
      const email = 'change-code-limits@kangwon.ac.kr';
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      await sendCode(signedIn.accessToken).expect(200);

      const cooldown = await sendCode(signedIn.accessToken).expect(429);
      expect(cooldown.body).toMatchObject({ code: 'AUTH_CODE_REQUEST_THROTTLED' });
      expect(retryAfterHeader(cooldown)).toBeLessThanOrEqual(production.cooldownSeconds);

      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      for (let attempt = 2; attempt <= production.backstopLimit; attempt += 1) {
        await sendCode(signedIn.accessToken).expect(200);
        await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      }
      const backstop = await sendCode(signedIn.accessToken).expect(429);
      expect(backstop.body).toMatchObject({
        code: 'AUTH_CODE_REQUEST_THROTTLED',
        retryAfterSeconds: retryAfterHeader(backstop),
      });
      expect(retryAfterHeader(backstop)).toBeGreaterThan(production.cooldownSeconds);
      expect(await auth.verificationCodes(email)).toHaveLength(production.backstopLimit);
    });

    it('keeps the change code limits apart from the reset code limits of the same address', async () => {
      const email = 'change-code-own-limits@kangwon.ac.kr';
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      await auth.sendCode('RESET_PASSWORD', email).expect(201);

      await sendCode(signedIn.accessToken).expect(200, { success: true });
    });

    it('treats wrong, voided, expired and replaced change codes like reset codes', async () => {
      const email = 'change-code-codes@kangwon.ac.kr';
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
      const verify = async (code: string) =>
        (await verifyCode(signedIn.accessToken, code).expect(200)).body as {
          success: boolean;
          code?: string;
        };
      const nextCode = async () => {
        await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
        await sendCode(signedIn.accessToken).expect(200);
        return auth.takeIssuedCode('CHANGE_PASSWORD', email);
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

    it('answers the sixth code check of one member in a minute with 429', async () => {
      const email = 'change-code-check-limit@kangwon.ac.kr';
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await verifyCode(signedIn.accessToken, '000000').expect(200);
      }

      await verifyCode(signedIn.accessToken, '000000').expect(429);
    });

    it('keeps the code check limit of one member from another on the same network', async () => {
      const signedIn: SignedIn[] = [];
      for (const email of ['change-code-first@kangwon.ac.kr', 'change-code-second@kangwon.ac.kr']) {
        await sessions.createAccount(email);
        signedIn.push(await sessions.signIn(email));
      }
      const [limited, other] = signedIn;
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await verifyCode(limited!.accessToken, '000000').expect(200);
      }
      await verifyCode(limited!.accessToken, '000000').expect(429);

      await verifyCode(other!.accessToken, '000000').expect(200);
    });
  });

  describe('the change transaction', () => {
    it.each([
      ['the replacement session', AuthSessionService, 'appendPreparedSession'],
      ['the change notice mail', AuthMailOutboxWriter, 'appendPasswordChanged'],
    ] as const)(
      'leaves the grant usable when %s cannot be written',
      async (_label, owner, method) => {
        const email = `change-code-rollback-${method.toLowerCase()}@kangwon.ac.kr`;
        const account = await sessions.createAccount(email);
        const signedIn = await sessions.signIn(email);
        const grant = await obtainChangeGrant(email, signedIn.accessToken);
        const service = suite.app.get<object>(owner) as Record<
          string,
          (...args: never[]) => unknown
        >;
        const spy = vi
          .spyOn(service, method)
          .mockRejectedValueOnce(new Error(`${method} unavailable`));

        try {
          await changeWithGrant(signedIn.accessToken, grant).expect(500);
        } finally {
          spy.mockRestore();
        }

        await expectNothingChanged(email, account.id, [signedIn.sessionId]);
        expect(
          await suite.prisma.verificationCode.count({
            where: { purpose: 'CHANGE_PASSWORD', consumedAt: { not: null } },
          }),
        ).toBe(0);
        expect((await changeWithGrant(signedIn.accessToken, grant).expect(200)).body).toMatchObject(
          { success: true },
        );
      },
    );

    it('shares one change limit between the current-password and the email-code routes (AU-R116)', async () => {
      const email = 'change-code-shared-limit@kangwon.ac.kr';
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await changeWithCurrent(signedIn.accessToken, 'Wrong13579').expect(200);
        await changeWithGrant(signedIn.accessToken, null).expect(200);
      }

      const limitedGrant = await changeWithGrant(signedIn.accessToken, null).expect(429);
      const limitedCurrent = await changeWithCurrent(signedIn.accessToken, SESSION_PASSWORD).expect(
        429,
      );

      for (const limited of [limitedGrant, limitedCurrent]) {
        expect(limited.body).toMatchObject({
          code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
          retryAfterSeconds: retryAfterHeader(limited),
        });
      }
      expect(await passwordIs(email, SESSION_PASSWORD)).toBe(true);
    });
  });

  describe('who may use the routes', () => {
    it.each([
      ['/auth/send-change-password-code', {}],
      ['/auth/verify-change-password-code', { code: '123456' }],
      ['/auth/change-password/email-code', { newPassword: NEW_PASSWORD }],
    ] as const)('refuses %s without a signed-in session', async (path, body) => {
      await request(auth.server()).post(path).send(body).expect(401);
    });

    it.each(['SYNTHETIC_UNATTENDED', 'SYNTHETIC_OWNER_CHECK'] as const)(
      'refuses the code routes to a %s account and sends it no code',
      async (kind) => {
        const email = `change-code-${kind.toLowerCase().replaceAll('_', '-')}@kangwon.ac.kr`;
        const account = await sessions.createAccount(email);
        expect(
          await auth.adminQuery(
            `UPDATE "UserAccount" SET "kind" = $2::"UserAccountKind" WHERE "id" = $1`,
            [account.id, kind],
          ),
        ).toBe(1);
        const signedIn = await sessions.signIn(email);

        for (const response of [
          await sendCode(signedIn.accessToken),
          await verifyCode(signedIn.accessToken, '123456'),
          await changeWithGrant(signedIn.accessToken, null),
        ]) {
          expect(response.status, JSON.stringify(response.body)).toBe(403);
          expect(response.body).toMatchObject({ code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' });
        }
        expect(await auth.verificationCodes(email)).toEqual([]);
      },
    );
  });

  it('keeps the new purpose and mail kind in the migrated enums', async () => {
    const rows = await suite.prisma.$queryRawUnsafe<Array<{ purpose: string; kind: string }>>(
      `SELECT
         array_to_string(enum_range(NULL::"VerificationCodePurpose"), ',') AS purpose,
         array_to_string(enum_range(NULL::"AuthMailKind"), ',') AS kind`,
    );

    expect(rows[0]?.purpose.split(',')).toContain('CHANGE_PASSWORD');
    expect(rows[0]?.kind.split(',')).toContain('PASSWORD_CHANGE_VERIFICATION');
  });
});
