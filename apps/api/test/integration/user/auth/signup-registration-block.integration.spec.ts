import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { PrismaClient } from '@repo/database/client';
import type { SanctionKind } from '@repo/database/enums';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { hashPassword } from '#user/auth/credentials/password-hashing/password-hash.js';
import { RetentionSweepScheduler } from '../../../../src/app/lifecycle/retention-sweep.scheduler.js';
import { createRegistrationBlockTx } from '#compliance/retention/registration-blocks/registration-block.repository.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  createAuthHttpBoundary,
  obtainSignupGrant,
  SIGNUP_PASSWORD,
  signupBody,
} from './auth-http-boundary.fixture.js';

// Where the policy limits a new account after a withdrawal (incident-enforcement.md IE-R5), the sign-up routes answer
// as they do for an address that already has an account.
const DAY_MS = 24 * 60 * 60 * 1_000;
const THREE_YEARS_MS = 365 * 3 * DAY_MS;
const EMAIL = 'withdrawn@kangwon.ac.kr';
const USER_ID = 'withdrawing-member';

describe('Signup after a withdrawal', () => {
  const suite = useIntegrationTestSuite('auth_signup_block');
  const auth = createAuthHttpBoundary(suite);
  // The runtime role may not write sanctions or read every column of a registration block.
  let adminPrisma: PrismaClient;

  beforeAll(() => {
    adminPrisma = createIntegrationAdminPrisma(suite.databaseSandbox);
  });
  afterAll(() => adminPrisma.$disconnect());

  beforeEach(async () => {
    auth.resetThrottles();
    await auth.seedSignupReferenceData();
  });

  async function seedMember() {
    await suite.prisma.userAccount.create({
      data: {
        id: USER_ID,
        email: EMAIL,
        emailNormalized: EMAIL,
        emailVerifiedAt: await suite.prisma.getDatabaseNow(),
        displayIdentity: { create: { nickname: '탈퇴예정', nicknameNormalized: '탈퇴예정' } },
        passwordCredential: { create: { passwordHash: await hashPassword(SIGNUP_PASSWORD) } },
        profileBasics: { create: { gender: 'M', campus: 'CHUNCHEON' } },
      },
    });
  }

  async function withdraw(userId = USER_ID): Promise<Date> {
    const session = await suite.app.get(AuthSessionService).issueAuthResult(userId, EMAIL, false);
    const response = await request(auth.server())
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: SIGNUP_PASSWORD })
      .expect(201);
    return new Date((response.body as { deletedAt: string }).deletedAt);
  }

  async function seedOpenReport() {
    const now = await suite.prisma.getDatabaseNow();
    await suite.prisma.reportCase.create({
      data: {
        reporterUserId: 'reporter',
        targetType: 'PROFILE',
        targetId: USER_ID,
        targetUserId: USER_ID,
        reason: 'THREAT',
        riskTier: 'HIGH',
        falseReportDisclaimerAcceptedAt: now,
        targetSnapshot: { schemaVersion: 1 },
      },
    });
  }

  async function seedSanction(
    kind: SanctionKind,
    input: { userId?: string; endsInDays?: number; revoked?: boolean } = {},
  ) {
    const now = await suite.prisma.getDatabaseNow();
    const startsAt = new Date(now.getTime() - DAY_MS);
    const sanction = await adminPrisma.sanction.create({
      data: {
        targetUserId: input.userId ?? USER_ID,
        kind,
        severity: 'CRITICAL',
        reason: 'THREAT',
        startsAt,
        endsAt:
          input.endsInDays === undefined
            ? null
            : new Date(now.getTime() + input.endsInDays * DAY_MS),
        ...(input.revoked ? { revokedAt: now, revokeReason: '재심에서 철회' } : {}),
        operatorAuditEventId: 'audit-1',
        createdAt: startsAt,
      },
    });
    return sanction;
  }

  /** A limit on an address that has no account now. */
  async function blockEmail() {
    const now = await suite.prisma.getDatabaseNow();
    await createRegistrationBlockTx(adminPrisma, {
      withdrawnUserId: 'withdrawn-before',
      email: EMAIL,
      block: {
        reason: 'PENDING_DECISION',
        sanctionId: null,
        blockedUntil: new Date(now.getTime() + DAY_MS),
      },
    });
  }

  async function expectSignupClosed() {
    const mailsBefore = await suite.prisma.authMailOutboxEvent.count();
    const limited = await auth.sendCode('SIGNUP', EMAIL).expect(201);
    expect(await auth.verificationCodes(EMAIL)).toEqual([]);
    expect(await suite.prisma.authMailOutboxEvent.count()).toBe(mailsBefore);

    const fresh = await auth.sendCode('SIGNUP', 'fresh@kangwon.ac.kr').expect(201);
    expect(limited.body).toEqual(fresh.body);
    expect(limited.body).toEqual({ success: true });
  }

  const limitedWithdrawals: Array<{
    name: string;
    seed: () => Promise<{ sanctionId: string | null; endsAt: Date | null }>;
    reason: string;
  }> = [
    {
      name: '끝나지 않은 신고의 대상',
      seed: async () => {
        await seedOpenReport();
        return { sanctionId: null, endsAt: null };
      },
      reason: 'PENDING_DECISION',
    },
    {
      name: '정지 중인 회원',
      seed: async () => {
        const sanction = await seedSanction('SUSPENSION', { endsInDays: 7 });
        return { sanctionId: sanction.id, endsAt: sanction.endsAt };
      },
      reason: 'SUSPENSION',
    },
    {
      name: '영구정지된 회원',
      seed: async () => ({ sanctionId: (await seedSanction('PERMANENT_BAN')).id, endsAt: null }),
      reason: 'PERMANENT_BAN',
    },
  ];

  it.each(limitedWithdrawals)(
    '$name: 탈퇴하면 같은 이메일의 가입 code 요청은 처음 보는 이메일과 같은 응답이고 메일이 나가지 않는다',
    async ({ seed, reason }) => {
      await seedMember();
      const { sanctionId, endsAt } = await seed();

      const deletedAt = await withdraw();

      const blocks = await adminPrisma.registrationBlock.findMany();
      expect(blocks).toHaveLength(1);
      expect(blocks[0]).toMatchObject({
        withdrawnUserId: USER_ID,
        reason,
        sanctionId,
        blockedUntil: endsAt ?? new Date(deletedAt.getTime() + THREE_YEARS_MS),
      });
      // The row names the address by its keyed hash only.
      expect(JSON.stringify(blocks)).not.toContain('withdrawn@');
      await expectSignupClosed();
    },
  );

  it.each<{ name: string; seed: () => Promise<unknown> }>([
    { name: '신고·제재가 없는 회원', seed: () => Promise.resolve() },
    { name: '경고만 받은 회원', seed: () => seedSanction('WARNING') },
    {
      name: '정지가 끝난 회원',
      seed: () => seedSanction('SUSPENSION', { endsInDays: -0.5 }),
    },
    {
      name: '영구정지가 철회된 회원',
      seed: () => seedSanction('PERMANENT_BAN', { revoked: true }),
    },
    {
      name: '다른 회원만 영구정지된 회원',
      seed: () => seedSanction('PERMANENT_BAN', { userId: 'someone-else' }),
    },
  ])('$name: 탈퇴한 뒤 같은 이메일로 다시 가입한다', async ({ seed }) => {
    await seedMember();
    await seed();

    await withdraw();

    expect(await adminPrisma.registrationBlock.count()).toBe(0);
    const grant = await obtainSignupGrant(auth, EMAIL);
    await auth.signup(signupBody(EMAIL), grant).expect(201);
    expect(await suite.prisma.userAccount.count({ where: { emailNormalized: EMAIL } })).toBe(1);
  });

  it('가입이 제한된 이메일의 제출은 이미 가입된 이메일과 같은 응답이고 계정과 session을 만들지 않는다', async () => {
    const grant = await obtainSignupGrant(auth, EMAIL);
    const registeredGrant = await obtainSignupGrant(auth, 'registered@kangwon.ac.kr');
    await auth
      .signup(signupBody('registered@kangwon.ac.kr', { nickname: '먼저가입' }), registeredGrant)
      .expect(201);
    const sessionsBefore = await suite.prisma.authSession.count();
    await blockEmail();

    const limited = await auth.signup(signupBody(EMAIL), grant).expect(201);
    const registered = await auth
      .signup(signupBody('registered@kangwon.ac.kr'), registeredGrant)
      .expect(201);

    expect(limited.body).toMatchObject({
      success: false,
      code: 'AUTH_EMAIL_ALREADY_REGISTERED',
    });
    expect(limited.body).toEqual(registered.body);
    expect(await suite.prisma.userAccount.count({ where: { emailNormalized: EMAIL } })).toBe(0);
    expect(await suite.prisma.authSession.count()).toBe(sessionsBefore);
  });

  it('제한된 이메일은 더 쓸 수 없는 가입 확인을 내도 이미 가입된 이메일과 같은 응답이다', async () => {
    const supersededGrant = await obtainSignupGrant(auth, EMAIL);
    auth.resetThrottles();
    await auth.ageCodeRequests(EMAIL, 3_600);
    await obtainSignupGrant(auth, EMAIL);
    const open = await auth.signup(signupBody(EMAIL), supersededGrant).expect(201);
    expect(open.body).toMatchObject({ code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED' });
    await blockEmail();

    const limited = await auth.signup(signupBody(EMAIL), supersededGrant).expect(201);

    expect(limited.body).toMatchObject({
      success: false,
      code: 'AUTH_EMAIL_ALREADY_REGISTERED',
    });
  });

  it('제한이 끝나면 다시 가입할 수 있고 정리 작업이 그 행을 지운다', async () => {
    await seedMember();
    await seedSanction('SUSPENSION', { endsInDays: 7 });
    await withdraw();
    await expectSignupClosed();

    const now = await suite.prisma.getDatabaseNow();
    await adminPrisma.registrationBlock.updateMany({
      data: { blockedUntil: new Date(now.getTime() - 1_000) },
    });
    auth.resetThrottles();
    await auth.ageCodeRequests(EMAIL, 3_600);
    const grant = await obtainSignupGrant(auth, EMAIL);
    await auth.signup(signupBody(EMAIL), grant).expect(201);

    const sweep = await suite.app.get(RetentionSweepScheduler).runSweep(now);
    expect(sweep.results['registration-block']).toMatchObject({ disposedCount: 1 });
    expect(await adminPrisma.registrationBlock.count()).toBe(0);
  });
});
