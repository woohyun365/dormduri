import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { toLegalKstDate } from '@repo/legal-util';
import { AuthPasswordHasher } from '../../../src/auth/application/auth-password-hasher.service.js';
import { PasswordHashCapacityUnavailableError } from '../../../src/auth/credentials/password-hashing/password-hash-admission.service.js';
import { hashPassword } from '../../../src/auth/credentials/password-hashing/password-hash.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import {
  applyCodeRequestEnv,
  createAuthHttpBoundary,
  obtainSignupGrant,
  readProductionCodeRequestDefaults,
  RESERVED_NICKNAME,
  retryAfterHeader,
  SIGNUP_LEGAL_IDS,
  SIGNUP_PASSWORD,
  signupBody,
  type CodeRequestDefaults,
} from './auth-http-boundary.fixture.js';

// Signup and signup-code boundaries through the HTTP routes with the production code request limits.
describe('Signup and verification code HTTP boundaries', () => {
  let production: CodeRequestDefaults;
  let restoreEnv: (() => void) | null = null;

  beforeAll(async () => {
    production = await readProductionCodeRequestDefaults();
    restoreEnv = applyCodeRequestEnv(production);
  });
  afterAll(() => restoreEnv?.());

  const suite = useIntegrationTestSuite('auth_signup_boundary');
  const auth = createAuthHttpBoundary(suite);

  beforeEach(async () => {
    auth.resetThrottles();
    await auth.seedSignupReferenceData();
  });

  async function seedUser(email: string, nickname: string) {
    await suite.prisma.userAccount.create({
      data: {
        email,
        emailNormalized: email,
        emailVerifiedAt: await suite.prisma.getDatabaseNow(),
        displayIdentity: { create: { nickname, nicknameNormalized: nickname } },
        passwordCredential: { create: { passwordHash: await hashPassword(SIGNUP_PASSWORD) } },
        profileBasics: { create: { gender: 'M', campus: 'CHUNCHEON' } },
      },
    });
  }

  async function outboxCount() {
    return suite.prisma.authMailOutboxEvent.count();
  }

  async function userCount(email: string) {
    return suite.prisma.userAccount.count({ where: { emailNormalized: email } });
  }

  async function grantConsumed(email: string) {
    const codes = await auth.verificationCodes(email);
    return codes.some((code) => code.consumedAt !== null && code.verifiedAt !== null);
  }

  it('production code request limits are a 30 second cooldown and 5 requests per 10 minutes', () => {
    expect(production).toEqual({
      cooldownSeconds: 30,
      backstopWindowSeconds: 600,
      backstopLimit: 5,
    });
  });

  describe('code request', () => {
    it('rejects a non-school address with the email format code and sends no mail', async () => {
      const response = await auth.sendCode('SIGNUP', 'student@example.com').expect(201);

      expect(response.body).toMatchObject({ success: false, code: 'AUTH_INVALID_EMAIL_FORMAT' });
      expect(await auth.verificationCodes('student@example.com')).toEqual([]);
      expect(await outboxCount()).toBe(0);
      expect(await suite.prisma.verificationCodeRequestLog.count()).toBe(0);
    });

    it('answers a registered address like a new one and issues no code or mail for it', async () => {
      await seedUser('registered@kangwon.ac.kr', '이미가입');

      const registered = await auth.sendCode('SIGNUP', 'registered@kangwon.ac.kr').expect(201);
      const fresh = await auth.sendCode('SIGNUP', 'fresh@kangwon.ac.kr').expect(201);

      expect(registered.body).toEqual(fresh.body);
      expect(registered.body).toEqual({ success: true });
      expect(await auth.verificationCodes('registered@kangwon.ac.kr')).toEqual([]);
      expect(await auth.verificationCodes('fresh@kangwon.ac.kr')).toHaveLength(1);
      expect(await outboxCount()).toBe(1);
    });

    it('rejects a repeat request inside the 30 second cooldown with Retry-After and allows it after', async () => {
      const email = 'cooldown@kangwon.ac.kr';
      await auth.sendCode('SIGNUP', email).expect(201, { success: true });

      const repeated = await auth.sendCode('SIGNUP', email).expect(429);
      expect(repeated.body).toMatchObject({
        success: false,
        code: 'AUTH_CODE_REQUEST_THROTTLED',
        retryAfterSeconds: retryAfterHeader(repeated),
      });
      expect(retryAfterHeader(repeated)).toBeGreaterThan(0);
      expect(retryAfterHeader(repeated)).toBeLessThanOrEqual(production.cooldownSeconds);

      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      await auth.sendCode('SIGNUP', email).expect(201, { success: true });
      expect(await auth.verificationCodes(email)).toHaveLength(2);
    });

    it('rejects the sixth request for one address inside 10 minutes with the wait time', async () => {
      const email = 'backstop@kangwon.ac.kr';
      for (let attempt = 1; attempt <= production.backstopLimit; attempt += 1) {
        await auth.sendCode('SIGNUP', email).expect(201, { success: true });
        await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      }

      const sixth = await auth.sendCode('SIGNUP', email).expect(429);
      const waitSeconds = retryAfterHeader(sixth);
      expect(sixth.body).toMatchObject({
        code: 'AUTH_CODE_REQUEST_THROTTLED',
        retryAfterSeconds: waitSeconds,
      });
      // The oldest of the five requests was moved back five cooldowns, so its window ends that much sooner.
      const oldestAge = production.backstopLimit * (production.cooldownSeconds + 1);
      expect(waitSeconds).toBeGreaterThan(production.backstopWindowSeconds - oldestAge - 5);
      expect(waitSeconds).toBeLessThanOrEqual(production.backstopWindowSeconds - oldestAge + 1);
      expect(await auth.verificationCodes(email)).toHaveLength(production.backstopLimit);

      await auth.ageCodeRequests(email, production.backstopWindowSeconds);
      await auth.sendCode('SIGNUP', email).expect(201, { success: true });
    });
  });

  describe('code verification', () => {
    async function wrongCodeBody(email: string, code: string) {
      return (await auth.verifyCode('SIGNUP', email, code).expect(201)).body as unknown;
    }

    function otherCode(code: string) {
      return code === '000000' ? '111111' : '000000';
    }

    it('treats the code sent before a new one like a wrong code and accepts only the new one', async () => {
      const email = 'resent@kangwon.ac.kr';
      await auth.sendCode('SIGNUP', email).expect(201);
      const firstCode = await auth.takeIssuedCode('SIGNUP', email);
      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      await auth.sendCode('SIGNUP', email).expect(201);
      const secondCode = await auth.takeIssuedCode('SIGNUP', email);
      expect(secondCode).not.toBe(firstCode);

      const previous = await wrongCodeBody(email, firstCode);
      const wrong = await wrongCodeBody(email, otherCode(secondCode));
      expect(previous).toEqual(wrong);
      expect(previous).toMatchObject({ success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' });

      const accepted = await auth.verifyCode('SIGNUP', email, secondCode).expect(201);
      expect(accepted.body).toMatchObject({ success: true, grantExpiresInSeconds: 900 });
    });

    it('rejects a wrong code and still accepts the right one afterwards', async () => {
      const email = 'retype@kangwon.ac.kr';
      await auth.sendCode('SIGNUP', email).expect(201);
      const code = await auth.takeIssuedCode('SIGNUP', email);

      expect(await wrongCodeBody(email, otherCode(code))).toMatchObject({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      });
      const [record] = await auth.verificationCodes(email);
      expect(record?.failedAttempts).toBe(1);

      await auth.verifyCode('SIGNUP', email, code).expect(201);
      expect((await auth.verificationCodes(email))[0]?.verifiedAt).toBeInstanceOf(Date);
    });

    it('voids a signup code after five wrong entries and verifies a newly requested code', async () => {
      const email = 'five-wrong@kangwon.ac.kr';
      await auth.sendCode('SIGNUP', email).expect(201);
      const code = await auth.takeIssuedCode('SIGNUP', email);

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await wrongCodeBody(email, otherCode(code));
      }
      // The route allows five checks a minute per IP; empty that window to see the code's own state.
      auth.resetThrottles();
      expect(await wrongCodeBody(email, code)).toMatchObject({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      });
      const [voided] = await auth.verificationCodes(email);
      expect(voided).toMatchObject({ failedAttempts: 5, verifiedAt: null });
      expect(voided?.consumedAt).toBeInstanceOf(Date);

      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      await auth.sendCode('SIGNUP', email).expect(201, { success: true });
      const newCode = await auth.takeIssuedCode('SIGNUP', email);
      await auth.verifyCode('SIGNUP', email, newCode).expect(201);
      expect((await auth.verificationCodes(email))[1]?.verifiedAt).toBeInstanceOf(Date);
    });

    it('rejects a signup code entered after its 10 minutes', async () => {
      const email = 'late-code@kangwon.ac.kr';
      await auth.sendCode('SIGNUP', email).expect(201);
      const code = await auth.takeIssuedCode('SIGNUP', email);
      await auth.ageVerificationCodes(email, 10 * 60 + 1);

      expect(await wrongCodeBody(email, code)).toMatchObject({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      });
      expect((await auth.verificationCodes(email))[0]?.verifiedAt).toBeNull();
    });

    it('answers the sixth code check from one IP in a minute with 429 and Retry-After', async () => {
      const statuses: number[] = [];
      let last: request.Response | null = null;
      for (let attempt = 1; attempt <= 6; attempt += 1) {
        last = await auth.verifyCode('SIGNUP', 'ip-limit@kangwon.ac.kr', '123456');
        statuses.push(last.status);
      }

      expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
      expect(retryAfterHeader(last!)).toBeGreaterThan(0);
      expect(retryAfterHeader(last!)).toBeLessThanOrEqual(60);
    });
  });

  describe('signup submission', () => {
    it.each(['termsVersionId', 'personalDataConsentVersionId', 'ageNoticeVersionId'] as const)(
      'rejects a signup without the required %s consent and keeps the grant',
      async (missing) => {
        const email = `missing-${missing.toLowerCase()}@kangwon.ac.kr`;
        const grant = await obtainSignupGrant(auth, email);
        const legalAcceptances: Record<string, string> = { ...SIGNUP_LEGAL_IDS };
        delete legalAcceptances[missing];

        const response = await auth
          .signup(signupBody(email, { legalAcceptances }), grant)
          .expect(400);

        expect(response.body).toMatchObject({ success: false, code: 'INVALID_REQUEST_BODY' });
        expect(await userCount(email)).toBe(0);
        expect(await grantConsumed(email)).toBe(false);
      },
    );

    it('rejects consent to a version replaced before submission with the stale code', async () => {
      const email = 'stale-terms@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);
      await insertNewerTermsVersion();

      const response = await auth.signup(signupBody(email), grant).expect(201);

      expect(response.body).toMatchObject({ success: false, code: 'AUTH_LEGAL_ACCEPTANCE_STALE' });
      expect(await userCount(email)).toBe(0);
      expect(await grantConsumed(email)).toBe(false);
    });

    it('records the four signup consents with the account in one transaction', async () => {
      const email = 'consents@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);

      await auth.signup(signupBody(email), grant).expect(201);

      const user = await suite.prisma.userAccount.findUniqueOrThrow({
        where: { emailNormalized: email },
      });
      const records = await suite.prisma.legalAcceptanceRecord.findMany({
        where: { userId: user.id },
      });
      expect(
        records
          .map(({ documentVersionId, kind, action, source }) => ({
            documentVersionId,
            kind: String(kind),
            action: String(action),
            source: String(source),
          }))
          .sort((left, right) => left.kind.localeCompare(right.kind)),
      ).toEqual(
        [
          {
            documentVersionId: SIGNUP_LEGAL_IDS.termsVersionId,
            kind: 'TERMS_OF_SERVICE',
            action: 'AGREE',
          },
          {
            documentVersionId: SIGNUP_LEGAL_IDS.privacyPolicyVersionIdShown,
            kind: 'PRIVACY_POLICY',
            action: 'SHOW',
          },
          {
            documentVersionId: SIGNUP_LEGAL_IDS.personalDataConsentVersionId,
            kind: 'PERSONAL_DATA_COLLECTION_USE_CONSENT',
            action: 'AGREE',
          },
          {
            documentVersionId: SIGNUP_LEGAL_IDS.ageNoticeVersionId,
            kind: 'AGE_14_OR_ABOVE_NOTICE',
            action: 'AGREE',
          },
        ]
          .map((record) => ({ ...record, source: 'SIGNUP' }))
          .sort((left, right) => left.kind.localeCompare(right.kind)),
      );
      // The account and its consents share the transaction's database time.
      for (const record of records) {
        expect(record.acceptedAt).toEqual(user.emailVerifiedAt);
      }
    });

    it('rejects a college that is not in the chosen campus, before and inside the transaction', async () => {
      const email = 'college@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);

      const offCatalog = await auth
        .signup(signupBody(email, { collegeCode: 'SAMCHEOK_ENGINEERING' }), grant)
        .expect(400);
      expect(offCatalog.body).toMatchObject({
        code: 'INVALID_REQUEST_BODY',
        fieldErrors: { collegeCode: ['선택한 캠퍼스의 단과대를 다시 선택해주세요.'] },
      });

      await suite.prisma.collegeMaster.update({
        where: { code: 'CHUNCHEON_IT' },
        data: { isActive: false },
      });
      const inactive = await auth.signup(signupBody(email), grant).expect(201);
      expect(inactive.body).toMatchObject({
        success: false,
        code: 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE',
      });
      expect(await userCount(email)).toBe(0);
      expect(await grantConsumed(email)).toBe(false);
    });

    it('signs up on a campus outside Chuncheon', async () => {
      const email = 'samcheok@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);

      await auth
        .signup(
          signupBody(email, { campus: 'SAMCHEOK', collegeCode: 'SAMCHEOK_ENGINEERING' }),
          grant,
        )
        .expect(201);

      const user = await suite.prisma.userAccount.findUniqueOrThrow({
        where: { emailNormalized: email },
        include: { academicIdentity: true, profileBasics: true },
      });
      expect(user.profileBasics?.campus).toBe('SAMCHEOK');
      expect(user.academicIdentity?.collegeCode).toBe('SAMCHEOK_ENGINEERING');
    });

    it('answers a resubmission after another tab finished the signup with the registered code', async () => {
      const email = 'two-tabs@kangwon.ac.kr';
      const firstTabGrant = await obtainSignupGrant(auth, email);
      // The second tab asks for a new code; delivering it supersedes the first tab's verified code.
      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      const secondTabGrant = await obtainSignupGrant(auth, email);
      const finished = await auth
        .signup(signupBody(email, { nickname: '둘째탭' }), secondTabGrant)
        .expect(201);
      expect(finished.body).toMatchObject({ success: true });

      for (const [tab, grant] of [
        ['first tab with the superseded grant', firstTabGrant],
        ['second tab again with the consumed grant', secondTabGrant],
      ] as const) {
        const resubmitted = await auth
          .signup(signupBody(email, { nickname: '첫째탭' }), grant)
          .expect(201);
        expect(resubmitted.body, tab).toMatchObject({
          success: false,
          code: 'AUTH_EMAIL_ALREADY_REGISTERED',
        });
      }
      expect(await userCount(email)).toBe(1);
    });

    it('answers the later of two simultaneous submissions with one grant with the registered code', async () => {
      const email = 'double-submit@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);
      const hasher = suite.app.get(AuthPasswordHasher);
      const hashSignupPassword = hasher.hashSignupPassword.bind(hasher);
      // Both submissions pass the grant check before either opens its transaction.
      let arrived = 0;
      let releaseBoth = () => {};
      const bothArrived = new Promise<void>((resolve) => {
        releaseBoth = resolve;
      });
      const hash = vi.spyOn(hasher, 'hashSignupPassword').mockImplementation(async (password) => {
        arrived += 1;
        if (arrived === 2) releaseBoth();
        await bothArrived;
        return hashSignupPassword(password);
      });

      let bodies: unknown[];
      try {
        const responses = await Promise.all([
          auth.signup(signupBody(email, { nickname: '먼저탭' }), grant).expect(201),
          auth.signup(signupBody(email, { nickname: '나중탭' }), grant).expect(201),
        ]);
        bodies = responses.map((response): unknown => response.body);
      } finally {
        hash.mockRestore();
      }

      expect(arrived).toBe(2);
      expect(bodies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ success: true }),
          expect.objectContaining({ success: false, code: 'AUTH_EMAIL_ALREADY_REGISTERED' }),
        ]),
      );
      expect(await userCount(email)).toBe(1);
    });

    it('requires verification again when the signup grant is older than 15 minutes', async () => {
      const email = 'grant-expired@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);
      await auth.ageVerificationCodes(email, 15 * 60 + 1);

      const response = await auth.signup(signupBody(email), grant).expect(201);

      expect(response.body).toMatchObject({
        success: false,
        code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
      });
      expect(await userCount(email)).toBe(0);
    });

    it('answers the sixth submission with one grant inside 10 minutes with 429', async () => {
      const email = 'submission-limit@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);
      // A password the policy rejects keeps every submission from finishing the signup.
      const rejected = signupBody(email, { password: 'short' });
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const response = await auth.signup(rejected, grant).expect(201);
        expect(response.body).toMatchObject({ code: 'AUTH_PASSWORD_POLICY_VIOLATION' });
      }

      const sixth = await auth.signup(signupBody(email), grant).expect(429);

      expect(sixth.body).toMatchObject({
        code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
        retryAfterSeconds: retryAfterHeader(sixth),
      });
      expect(retryAfterHeader(sixth)).toBeGreaterThan(0);
      expect(retryAfterHeader(sixth)).toBeLessThanOrEqual(600);
      expect(await userCount(email)).toBe(0);
    });

    it('answers password hash capacity exhaustion with 503 and Retry-After and keeps the grant', async () => {
      const email = 'hash-capacity@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);
      const hasher = suite.app.get(AuthPasswordHasher);
      const hash = vi
        .spyOn(hasher, 'hashSignupPassword')
        .mockRejectedValueOnce(new PasswordHashCapacityUnavailableError(7));

      try {
        const response = await auth.signup(signupBody(email), grant).expect(503);
        expect(response.headers['retry-after']).toBe('7');
        expect(response.body).toMatchObject({
          success: false,
          code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
          retryAfterSeconds: 7,
        });
      } finally {
        hash.mockRestore();
      }
      expect(await userCount(email)).toBe(0);
      expect(await grantConsumed(email)).toBe(false);

      await auth.signup(signupBody(email), grant).expect(201);
      expect(await userCount(email)).toBe(1);
    });

    it('signs up again right away with the school address of a deleted account', async () => {
      const email = 'rejoin@kangwon.ac.kr';
      const grant = await obtainSignupGrant(auth, email);
      const first = await auth.signup(signupBody(email, { nickname: '첫가입' }), grant).expect(201);
      const { accessToken } = first.body as { accessToken: string };
      await request(auth.server())
        .post('/api/users/me/delete')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ password: SIGNUP_PASSWORD })
        .expect(201);

      await auth.ageCodeRequests(email, production.cooldownSeconds + 1);
      const rejoinGrant = await obtainSignupGrant(auth, email);
      await auth.signup(signupBody(email, { nickname: '다시가입' }), rejoinGrant).expect(201);

      const rejoined = await suite.prisma.userAccount.findUniqueOrThrow({
        where: { emailNormalized: email },
      });
      const deleted = await suite.prisma.userAccount.findMany({
        where: { deletedAt: { not: null } },
      });
      expect(deleted).toHaveLength(1);
      expect(deleted[0]?.id).not.toBe(rejoined.id);
      expect(deleted[0]?.emailNormalized).not.toBe(email);
    });
  });

  describe('signup verification grant', () => {
    it('rejects nickname validation and signup without a verified email', async () => {
      const email = 'no-grant@kangwon.ac.kr';
      const forged = `v1.forged.${'g'.repeat(43)}`;

      for (const grant of [undefined, forged]) {
        const validation = await auth.validateNickname('검증없이', grant).expect(200);
        expect(validation.body).toMatchObject({
          success: false,
          code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
        });
        const signup = await auth.signup(signupBody(email), grant).expect(201);
        expect(signup.body).toMatchObject({
          success: false,
          code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
        });
      }
      expect(await userCount(email)).toBe(0);
    });

    it('rejects a grant verified for another address without telling whether it is registered', async () => {
      await seedUser('other@kangwon.ac.kr', '다른계정');
      const grant = await obtainSignupGrant(auth, 'owner@kangwon.ac.kr');

      const response = await auth.signup(signupBody('other@kangwon.ac.kr'), grant).expect(201);

      expect(response.body).toMatchObject({ code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED' });
      expect(await userCount('other@kangwon.ac.kr')).toBe(1);
    });
  });

  describe('nickname validation', () => {
    it('reports available, taken, invalid and reserved nicknames and reserves none of them', async () => {
      await seedUser('taken@kangwon.ac.kr', '먼저가입');
      const grant = await obtainSignupGrant(auth, 'nickname@kangwon.ac.kr');
      const validate = async (nickname: string) =>
        (await auth.validateNickname(nickname, grant).expect(200)).body as unknown;

      expect(await validate('새닉네임')).toEqual({ success: true, nickname: '새닉네임' });
      expect(await validate('먼저가입')).toMatchObject({ code: 'AUTH_NICKNAME_ALREADY_TAKEN' });
      expect(await validate('한글abc')).toMatchObject({
        code: 'AUTH_SIGNUP_NICKNAME_INVALID',
        fieldErrors: { nickname: expect.any(String) as unknown },
      });
      expect(await validate(RESERVED_NICKNAME)).toMatchObject({
        code: 'AUTH_SIGNUP_NICKNAME_NOT_ALLOWED',
        fieldErrors: { nickname: expect.any(String) as unknown },
      });

      expect(await suite.prisma.userDisplayIdentity.count()).toBe(1);
      await seedUser('another@kangwon.ac.kr', '새닉네임');
      expect(await validate('새닉네임')).toMatchObject({ code: 'AUTH_NICKNAME_ALREADY_TAKEN' });
    });

    it('answers the 21st nickname check with one grant in a minute with 429 and Retry-After', async () => {
      const grant = await obtainSignupGrant(auth, 'nickname-limit@kangwon.ac.kr');
      for (let attempt = 1; attempt <= 20; attempt += 1) {
        await auth
          .validateNickname(`확인${String.fromCharCode(0xac00 + attempt)}`, grant)
          .expect(200);
      }

      const limited = await auth.validateNickname('확인끝', grant).expect(429);

      expect(limited.body).toMatchObject({
        success: false,
        code: 'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED',
        retryAfterSeconds: retryAfterHeader(limited),
      });
      expect(retryAfterHeader(limited)).toBeGreaterThan(0);
      expect(retryAfterHeader(limited)).toBeLessThanOrEqual(60);
    });
  });

  // A newer terms of service version in effect from today (KST), published past its notice period.
  async function insertNewerTermsVersion() {
    const now = await suite.prisma.getDatabaseNow();
    const client = new Client({ connectionString: suite.databaseSandbox.databaseUrl });
    await client.connect();
    try {
      await client.query(
        `
          INSERT INTO "LegalDocumentVersion" (
            "id", "kind", "version", "title", "summaryItems", "sections", "changeSummary",
            "noticeClass", "effectiveDate", "contentDigest", "publishedAt"
          ) VALUES (
            'auth-http-terms-revised', 'TERMS_OF_SERVICE', 'auth-http-terms-revised', '개정 이용약관',
            '[]'::jsonb, '[{"type":"paragraph","text":"본문"}]'::jsonb, '변경 요약',
            'GENERAL', $1::date, repeat('1', 64), $2::timestamptz - interval '8 days'
          )
        `,
        [toLegalKstDate(now), now],
      );
    } finally {
      await client.end();
    }
  }
});
