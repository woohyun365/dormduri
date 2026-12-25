import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import type { ContentMeasureStatus } from '@repo/database/enums';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createSessionHttp } from '../auth/session-http.fixture.js';

const REPLACED = '바뀐이름';
const REFUSED = { result: 'REJECTED', reason: 'MODERATION_REJECTED' };
const AVAILABLE = { result: 'AVAILABLE' };
const DAY_MS = 24 * 60 * 60 * 1_000;

// The nickname an operator replaced (community-safety CS-R9) through the check and the save routes, with the grants of
// the app role: the change is read from the history of profiles and the measure from the ledger of safety.
describe('Replaced nickname HTTP boundary', () => {
  const suite = useIntegrationTestSuite('profiles_replaced_nickname');
  const sessions = createSessionHttp(suite);

  // The app role reads the ledger and does not write it.
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  beforeEach(async () => {
    await seedBaseSeasonFixtures(suite.prisma);
  });

  async function signUp(email: string) {
    const { id } = await sessions.createAccount(email);
    await suite.prisma.userAcademicIdentity.create({
      data: { userId: id, collegeCode: 'CHUNCHEON_ARTS_ENGINEERING', birthYear: 2002 },
    });
    const { accessToken } = await sessions.signIn(email);
    return { id, accessToken };
  }

  async function seedReplacement(userId: string, status: ContentMeasureStatus) {
    const now = await suite.prisma.getDatabaseNow();
    const measure = await admin.contentMeasure.create({
      data: {
        targetUserId: userId,
        targetType: 'NICKNAME',
        targetId: `change-of-${userId}`,
        status,
        reason: 'OTHER',
        hiddenAt: now,
        deletionDueAt: new Date(now.getTime() + 30 * DAY_MS),
        ...(status === 'HIDDEN' ? {} : { closedAt: now }),
        ...(status === 'RESTORED'
          ? { restoreReason: '이의를 받아들임', restoreAuditEventId: 'audit-2' }
          : {}),
        operatorAuditEventId: 'audit-1',
        createdAt: now,
      },
    });
    await admin.userDisplayIdentityNicknameChangeEvent.create({
      data: {
        id: `change-of-${userId}`,
        userId,
        source: 'POLICY_ENFORCEMENT',
        reason: 'ENFORCEMENT_ACTION',
        actorType: 'ADMIN',
        operatorAuditEventId: 'audit-1',
        contentMeasureId: measure.id,
        previousNickname: REPLACED,
        previousNicknameNormalized: REPLACED,
        nextNickname: '회원123456',
        nextNicknameNormalized: '회원123456',
        changedAt: now,
      },
    });
  }

  async function check(accessToken: string, nickname: string): Promise<unknown> {
    const response = await request(sessions.server())
      .post('/api/users/me/nickname/check')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ nickname });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body;
  }

  function save(accessToken: string, nickname: string) {
    return request(sessions.server())
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ displayIdentity: { nickname } });
  }

  async function nicknameOf(userId: string) {
    const identity = await suite.prisma.userDisplayIdentity.findUniqueOrThrow({
      where: { userId },
      select: { nickname: true },
    });
    return identity.nickname;
  }

  it.each(['HIDDEN', 'DELETED'] as const)(
    'refuses it to the member while the measure is %s, as a blocked word is refused',
    async (status) => {
      const member = await signUp('replaced-member@kangwon.ac.kr');
      await seedReplacement(member.id, status);
      const before = await nicknameOf(member.id);

      await expect(check(member.accessToken, REPLACED)).resolves.toEqual(REFUSED);
      const refused = await save(member.accessToken, REPLACED);

      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
      expect(refused.body).toMatchObject({
        code: 'NICKNAME_MODERATION_REJECTED',
        error: '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
      });
      await expect(nicknameOf(member.id)).resolves.toBe(before);

      // Any other nickname is theirs to choose.
      const accepted = await save(member.accessToken, '다른이름');
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      await expect(nicknameOf(member.id)).resolves.toBe('다른이름');
    },
  );

  it('gives it back once the measure is restored', async () => {
    const member = await signUp('replaced-restored@kangwon.ac.kr');
    await seedReplacement(member.id, 'RESTORED');

    await expect(check(member.accessToken, REPLACED)).resolves.toEqual(AVAILABLE);
    const accepted = await save(member.accessToken, REPLACED);

    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    await expect(nicknameOf(member.id)).resolves.toBe(REPLACED);
  });

  it('refuses it to that member only', async () => {
    const member = await signUp('replaced-owner@kangwon.ac.kr');
    const other = await signUp('replaced-other@kangwon.ac.kr');
    await seedReplacement(member.id, 'HIDDEN');

    await expect(check(member.accessToken, REPLACED)).resolves.toEqual(REFUSED);
    await expect(check(other.accessToken, REPLACED)).resolves.toEqual(AVAILABLE);
  });
});
