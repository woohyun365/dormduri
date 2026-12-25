import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import { toLegalKstDate } from '@repo/legal-util';
import { normalizeForModeration } from '@repo/moderation-util';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createAuthHttpBoundary, retryAfterHeader } from '../auth/auth-http-boundary.fixture.js';
import { createSessionHttp } from '../auth/session-http.fixture.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const RESERVED_TERM = '운영자';
const CHECK_PATH = '/api/users/me/nickname/check';
const TERMS_INITIAL_ID = 'nick-terms-initial';
const TERMS_RECONSENT_ID = 'nick-terms-reconsent';

// The signed-in member's nickname check (authentication AU-R50·AU-R116) through the real route:
// the shared nickname policy judges the value, nothing is saved, the reconsent and synthetic account guards refuse
// before the check, and each member has a 20 per minute budget of their own.
describe('Current user nickname check HTTP boundary', () => {
  const suite = useIntegrationTestSuite('profiles_nickname_check');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  // The app role reads the word list and does not write it.
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  beforeEach(async () => {
    auth.resetThrottles();
    await admin.moderationTerm.create({
      data: {
        term: RESERVED_TERM,
        normalizedTerm: normalizeForModeration(RESERVED_TERM),
        category: 'RESERVED_NICKNAME',
        matchMode: 'EXACT',
        surface: 'NICKNAME',
      },
    });
  });

  function check(accessToken: string, body: unknown) {
    return request(sessions.server())
      .post(CHECK_PATH)
      .set('Authorization', `Bearer ${accessToken}`)
      .send(body as object);
  }

  async function expectChecked(accessToken: string, nickname: string, expected: unknown) {
    const response = await check(accessToken, { nickname });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toEqual(expected);
  }

  async function nicknameOf(userId: string) {
    return suite.prisma.userDisplayIdentity.findUniqueOrThrow({
      where: { userId },
      select: { nickname: true, nicknameNormalized: true, nicknameChangedAt: true },
    });
  }

  it('judges a free, a taken and the current nickname without saving anything', async () => {
    const other = await sessions.createAccount('nick-other@kangwon.ac.kr');
    const member = await sessions.createAccount('nick-member@kangwon.ac.kr');
    const { accessToken } = await sessions.signIn('nick-member@kangwon.ac.kr');
    const before = await nicknameOf(member.id);
    const otherNickname = (await nicknameOf(other.id)).nickname;

    await expectChecked(accessToken, '새이름', { result: 'AVAILABLE' });
    await expectChecked(accessToken, otherNickname, {
      result: 'REJECTED',
      reason: 'ALREADY_TAKEN',
    });
    await expectChecked(accessToken, before.nickname, {
      result: 'REJECTED',
      reason: 'SAME_AS_CURRENT',
    });
    // The value is canonicalized before it is compared, as the save does.
    await expectChecked(accessToken, `  ${before.nickname}  `, {
      result: 'REJECTED',
      reason: 'SAME_AS_CURRENT',
    });

    expect(await nicknameOf(member.id)).toEqual(before);
    await expect(suite.prisma.userDisplayIdentityNicknameChangeEvent.count()).resolves.toBe(0);
  });

  it('turns a format and a moderation rejection of the shared policy into their reasons', async () => {
    await sessions.createAccount('nick-format@kangwon.ac.kr');
    const { accessToken } = await sessions.signIn('nick-format@kangwon.ac.kr');

    for (const nickname of ['한글abc', '가', '12345', '가나다라마바사아자']) {
      await expectChecked(accessToken, nickname, { result: 'REJECTED', reason: 'INVALID_FORMAT' });
    }
    await expectChecked(accessToken, RESERVED_TERM, {
      result: 'REJECTED',
      reason: 'MODERATION_REJECTED',
    });
  });

  it('refuses an empty or malformed body with 400 before the check', async () => {
    await sessions.createAccount('nick-empty@kangwon.ac.kr');
    const { accessToken } = await sessions.signIn('nick-empty@kangwon.ac.kr');

    for (const body of [
      { nickname: '' },
      { nickname: '   ' },
      {},
      { nickname: 3 },
      { nickname: '새이름', extra: 1 },
    ]) {
      const response = await check(accessToken, body);
      expect(response.status, JSON.stringify(response.body)).toBe(400);
    }
  });

  it('refuses a request without a session with 401', async () => {
    const response = await request(sessions.server()).post(CHECK_PATH).send({ nickname: '새이름' });
    expect(response.status, JSON.stringify(response.body)).toBe(401);
  });

  it('keeps a member who owes reconsent behind the gate', async () => {
    const databaseNow = await suite.prisma.getDatabaseNow();
    const versions = [
      ...[
        'TERMS_OF_SERVICE',
        'PRIVACY_POLICY',
        'PERSONAL_DATA_COLLECTION_USE_CONSENT',
        'AGE_14_OR_ABOVE_NOTICE',
      ].map((kind) => ({
        id: kind === 'TERMS_OF_SERVICE' ? TERMS_INITIAL_ID : `nick-${kind.toLowerCase()}-initial`,
        kind,
        noticeClass: 'INITIAL',
        consentRequired: false,
        effectiveInDays: -40,
      })),
      {
        id: TERMS_RECONSENT_ID,
        kind: 'TERMS_OF_SERVICE',
        noticeClass: 'GENERAL',
        consentRequired: true,
        effectiveInDays: -1,
      },
    ];
    for (const version of versions) {
      await auth.adminQuery(
        `INSERT INTO "LegalDocumentVersion" (
           "id", "kind", "version", "title", "summaryItems", "sections", "changeSummary",
           "noticeClass", "consentRequired", "effectiveDate", "contentDigest", "publishedAt"
         ) VALUES (
           $1, $2::"LegalDocumentKind", $1, $1, '[]'::jsonb,
           '[{"type":"paragraph","text":"본문"}]'::jsonb, '변경 요약',
           $3::"LegalNoticeClass", $4, $5::date, repeat('0', 64),
           $6::timestamptz - interval '50 days'
         )`,
        [
          version.id,
          version.kind,
          version.noticeClass,
          version.consentRequired,
          toLegalKstDate(new Date(databaseNow.getTime() + version.effectiveInDays * DAY_MS)),
          databaseNow,
        ],
      );
    }
    const member = await sessions.createAccount('nick-reconsent@kangwon.ac.kr');
    await suite.prisma.legalAcceptanceRecord.create({
      data: {
        userId: member.id,
        documentVersionId: TERMS_INITIAL_ID,
        kind: 'TERMS_OF_SERVICE',
        action: 'AGREE',
        source: 'SIGNUP',
      },
    });
    const login = await sessions.login('nick-reconsent@kangwon.ac.kr').expect(200);
    expect(login.body).toMatchObject({ success: true, reconsentRequired: true });

    const response = await check((login.body as { accessToken: string }).accessToken, {
      nickname: '새이름',
    });
    expect(response.status, JSON.stringify(response.body)).toBe(403);
    expect(response.body).toMatchObject({ code: 'AUTH_RECONSENT_REQUIRED' });
  });

  it.each(['SYNTHETIC_UNATTENDED', 'SYNTHETIC_OWNER_CHECK'] as const)(
    'refuses a %s account',
    async (kind) => {
      const email = `nick-${kind.toLowerCase().replaceAll('_', '-')}@kangwon.ac.kr`;
      const account = await sessions.createAccount(email);
      expect(
        await auth.adminQuery(
          `UPDATE "UserAccount" SET "kind" = $2::"UserAccountKind" WHERE "id" = $1`,
          [account.id, kind],
        ),
      ).toBe(1);
      const { accessToken } = await sessions.signIn(email);

      const response = await check(accessToken, { nickname: '새이름' });
      expect(response.status, JSON.stringify(response.body)).toBe(403);
      expect(response.body).toMatchObject({ code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' });
    },
  );

  it('limits each member to 20 checks a minute and leaves other members their own budget', async () => {
    // A member no other case signs in as, so the count is this case's alone.
    await sessions.createAccount('nick-budget@kangwon.ac.kr');
    await sessions.createAccount('nick-budget-other@kangwon.ac.kr');
    const limitedMember = await sessions.signIn('nick-budget@kangwon.ac.kr');
    const otherMember = await sessions.signIn('nick-budget-other@kangwon.ac.kr');

    for (let attempt = 1; attempt <= 20; attempt += 1) {
      await expectChecked(limitedMember.accessToken, '새이름', { result: 'AVAILABLE' });
    }
    const limited = await check(limitedMember.accessToken, { nickname: '새이름' });
    expect(limited.status, JSON.stringify(limited.body)).toBe(429);
    expect(retryAfterHeader(limited)).toBeGreaterThan(0);
    expect(retryAfterHeader(limited)).toBeLessThanOrEqual(60);
    expect(limited.body).toMatchObject({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      retryAfterSeconds: retryAfterHeader(limited),
    });
    // A rejected body still counts: the budget is spent before the policy reads the database.
    const limitedAgain = await check(limitedMember.accessToken, { nickname: RESERVED_TERM });
    expect(limitedAgain.status, JSON.stringify(limitedAgain.body)).toBe(429);

    await expectChecked(otherMember.accessToken, '새이름', { result: 'AVAILABLE' });
  });
});
