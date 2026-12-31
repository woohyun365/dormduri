import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import type { AccountDeletionReason } from '@repo/account-contract';
import type {
  Campus,
  ReportResolution,
  SafetyRetentionRequestKind,
  SanctionKind,
} from '@repo/database/enums';
import { hashPassword } from '#user/auth/credentials/password-hashing/password-hash.js';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { RetentionSweepScheduler } from '../../../../src/app/lifecycle/retention-sweep.scheduler.js';
import { formatKstDate, toDateColumn } from '#platform/time/kst-date.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  createAuthHttpBoundary,
  obtainSignupGrant,
  SIGNUP_PASSWORD,
  signupBody,
} from '../auth/auth-http-boundary.fixture.js';

// Members who withdraw and sign up again with the same email, through the real routes. The runtime role may not write
// sanctions or read the hash columns, so those rows go through the suite admin connection.
export const DAY_MS = 24 * 60 * 60 * 1_000;
export const emailOf = (userId: string) => `${userId}@kangwon.ac.kr`;

export function useAccountRejoinFixture(schemaPrefix: string) {
  const suite = useIntegrationTestSuite(schemaPrefix);
  const auth = createAuthHttpBoundary(suite);
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });
  afterAll(() => admin.$disconnect());
  beforeEach(async () => {
    auth.resetThrottles();
    await auth.seedSignupReferenceData();
  });

  const accessToken = async (userId: string, email: string) =>
    (await suite.app.get(AuthSessionService).issueAuthResult(userId, email, false)).accessToken;

  return {
    suite,
    auth,
    get admin() {
      return admin;
    },
    accessToken,

    async seedMember(userId: string, campus: Campus = 'CHUNCHEON') {
      await suite.prisma.userAccount.create({
        data: {
          id: userId,
          email: emailOf(userId),
          emailNormalized: emailOf(userId),
          emailVerifiedAt: await suite.prisma.getDatabaseNow(),
          displayIdentity: { create: { nickname: userId, nicknameNormalized: userId } },
          passwordCredential: { create: { passwordHash: await hashPassword(SIGNUP_PASSWORD) } },
          profileBasics: { create: { gender: 'M', campus } },
        },
      });
    },

    async withdraw(
      userId: string,
      input: { email?: string; reason?: AccountDeletionReason; note?: string } = {},
    ): Promise<Date> {
      const token = await accessToken(userId, input.email ?? emailOf(userId));
      const response = await request(auth.server())
        .post('/api/users/me/delete')
        .set('Authorization', `Bearer ${token}`)
        .send({
          password: SIGNUP_PASSWORD,
          ...(input.reason ? { reason: input.reason } : {}),
          ...(input.note === undefined ? {} : { note: input.note }),
        })
        .expect(201);
      return new Date((response.body as { deletedAt: string }).deletedAt);
    },

    /** The sign-up code of an email that may have asked for one before. */
    async signupGrant(email: string): Promise<string> {
      auth.resetThrottles();
      await auth.ageCodeRequests(email, 3_600);
      return obtainSignupGrant(auth, email);
    },

    async signUp(email: string, overrides: Record<string, unknown> = {}): Promise<string> {
      const grant = await this.signupGrant(email);
      await auth.signup(signupBody(email, overrides), grant).expect(201);
      const account = await suite.prisma.userAccount.findUniqueOrThrow({
        where: { emailNormalized: email },
        select: { id: true },
      });
      return account.id;
    },

    seedBlock(blockerUserId: string, blockedUserId: string) {
      return suite.prisma.userBlock.create({ data: { blockerUserId, blockedUserId } });
    },

    /** A season of a campus that ends the given number of days from today. */
    async seedSeason(id: string, input: { campus?: Campus; endsInDays: number; year?: number }) {
      const now = await suite.prisma.getDatabaseNow();
      const day = (offset: number) =>
        toDateColumn(formatKstDate(new Date(now.getTime() + offset * DAY_MS)));
      await suite.prisma.season.create({
        data: {
          id,
          campusCode: input.campus ?? 'CHUNCHEON',
          academicYear: input.year ?? 2026,
          semester: 1,
          name: id,
          preparationStartDate: day(input.endsInDays - 60),
          matchingStartDate: day(input.endsInDays - 50),
          seasonEndDate: day(input.endsInDays),
        },
      });
    },

    seedParticipant(userId: string, seasonId: string) {
      return suite.prisma.seasonParticipant.create({
        data: { seasonId, userId, campusCodeSnapshot: 'CHUNCHEON', genderSnapshot: 'M' },
      });
    },

    async seedSeasonWithdrawal(userId: string, seasonId: string, campus: Campus = 'CHUNCHEON') {
      const now = await suite.prisma.getDatabaseNow();
      await suite.prisma.seasonParticipant.create({
        data: {
          seasonId,
          userId,
          participationIntent: 'DECLINED',
          declinedAt: now,
          participantStatus: 'WITHDRAWN',
          withdrawnAt: now,
          campusCodeSnapshot: campus,
          genderSnapshot: 'M',
        },
      });
    },

    async seedSanction(
      targetUserId: string,
      kind: SanctionKind,
      input: { madeDaysAgo?: number; endsInDays?: number; revoked?: boolean } = {},
    ) {
      const now = await suite.prisma.getDatabaseNow();
      const startsAt = new Date(now.getTime() - (input.madeDaysAgo ?? 0) * DAY_MS);
      return admin.sanction.create({
        data: {
          targetUserId,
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
    },

    async seedOpenReport(targetUserId: string) {
      return suite.prisma.reportCase.create({
        data: {
          reporterUserId: `reporter-of-${targetUserId}`,
          targetType: 'PROFILE',
          targetId: targetUserId,
          targetUserId,
          reason: 'THREAT',
          riskTier: 'HIGH',
          falseReportDisclaimerAcceptedAt: await suite.prisma.getDatabaseNow(),
          targetSnapshot: { schemaVersion: 1 },
        },
      });
    },

    async seedContentMeasure(targetUserId: string, input: { restored?: boolean } = {}) {
      const now = await suite.prisma.getDatabaseNow();
      await admin.contentMeasure.create({
        data: {
          targetUserId,
          targetType: 'SEASON_PROFILE_INTRO',
          targetId: `${targetUserId}-participant`,
          reason: 'OTHER',
          hiddenAt: now,
          deletionDueAt: new Date(now.getTime() + 30 * DAY_MS),
          operatorAuditEventId: 'audit-1',
          ...(input.restored
            ? {
                status: 'RESTORED',
                closedAt: now,
                restoreReason: '재심에서 복원',
                restoreAuditEventId: 'audit-2',
              }
            : {}),
        },
      });
    },

    /** Closes the report as the backoffice does. */
    async closeReport(reportCaseId: string, resolution: ReportResolution) {
      await admin.reportCase.update({
        where: { id: reportCaseId },
        data: {
          status: 'RESOLVED',
          resolution,
          closedAt: await suite.prisma.getDatabaseNow(),
        },
      });
    },

    async requestRetention(
      kind: SafetyRetentionRequestKind,
      targetUserId: string,
      reportCaseId: string,
    ) {
      await admin.safetyRetentionRequest.create({
        data: {
          kind,
          targetUserId,
          reportCaseId,
          requestedAt: await suite.prisma.getDatabaseNow(),
        },
      });
    },

    async sweep(now?: Date) {
      return suite.app
        .get(RetentionSweepScheduler)
        .runSweep(now ?? (await suite.prisma.getDatabaseNow()));
    },

    carryovers() {
      return admin.accountCarryover.findMany({ orderBy: { withdrawnUserId: 'asc' } });
    },
  };
}

export type AccountRejoinFixture = ReturnType<typeof useAccountRejoinFixture>;
