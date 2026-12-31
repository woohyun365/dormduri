import type { INestApplication } from '@nestjs/common';
import { getStorageToken, type ThrottlerStorageService } from '@nestjs/throttler';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { hashPassword } from '#user/auth/credentials/password-hashing/password-hash.js';
import { RetentionSweepScheduler } from '../../../src/app/lifecycle/retention-sweep.scheduler.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from './integration-app.js';
import type { PrismaClient } from '@repo/database/client';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from './integration-db.js';
import {
  DEFAULT_LIFESTYLE,
  toCompleteLifestyleColumnData,
} from './fixtures/lifestyle-profile.fixture.js';
import { seedBaseSeasonFixtures } from './fixtures/reference-data.fixture.js';
import { createRetentionTestKey, createRetentionTestOpenKeyring } from './retention-test-keys.js';

// The API gets the public keys; tests open what it stored with the private keys (data-retention.md DR-R24).
const retentionTestKeys = {
  IDENTITY: createRetentionTestKey('account-deletion-identity-v1'),
  NICKNAME_AUDIT: createRetentionTestKey('account-deletion-nickname-v1'),
  ACADEMIC_IDENTITY_AUDIT: createRetentionTestKey('account-deletion-academic-v1'),
  SEASON_PROFILE_HISTORY: createRetentionTestKey('account-deletion-profile-v1'),
  MATCH_HISTORY: createRetentionTestKey('account-deletion-match-v1'),
  CHAT_BODY: createRetentionTestKey('account-deletion-chat-v1'),
  AUTH_SECURITY_RECORD: createRetentionTestKey('account-deletion-auth-v1'),
};

export const accountLifecycleRetentionOpenKeyring = createRetentionTestOpenKeyring(
  Object.values(retentionTestKeys),
);

const retainedVaultEnv = {
  RETENTION_IDENTITY_PUBLIC_KEY_BASE64: retentionTestKeys.IDENTITY.publicKeyBase64,
  RETENTION_IDENTITY_KEY_VERSION: retentionTestKeys.IDENTITY.keyVersion,
  RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64:
    retentionTestKeys.NICKNAME_AUDIT.publicKeyBase64,
  RETENTION_VAULT_NICKNAME_AUDIT_KEY_VERSION: retentionTestKeys.NICKNAME_AUDIT.keyVersion,
  RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_PUBLIC_KEY_BASE64:
    retentionTestKeys.ACADEMIC_IDENTITY_AUDIT.publicKeyBase64,
  RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_KEY_VERSION:
    retentionTestKeys.ACADEMIC_IDENTITY_AUDIT.keyVersion,
  RETENTION_VAULT_SEASON_PROFILE_HISTORY_PUBLIC_KEY_BASE64:
    retentionTestKeys.SEASON_PROFILE_HISTORY.publicKeyBase64,
  RETENTION_VAULT_SEASON_PROFILE_HISTORY_KEY_VERSION:
    retentionTestKeys.SEASON_PROFILE_HISTORY.keyVersion,
  RETENTION_VAULT_MATCH_HISTORY_PUBLIC_KEY_BASE64: retentionTestKeys.MATCH_HISTORY.publicKeyBase64,
  RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION: retentionTestKeys.MATCH_HISTORY.keyVersion,
  RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64: retentionTestKeys.CHAT_BODY.publicKeyBase64,
  RETENTION_VAULT_CHAT_BODY_KEY_VERSION: retentionTestKeys.CHAT_BODY.keyVersion,
  RETENTION_VAULT_AUTH_SECURITY_RECORD_PUBLIC_KEY_BASE64:
    retentionTestKeys.AUTH_SECURITY_RECORD.publicKeyBase64,
  RETENTION_VAULT_AUTH_SECURITY_RECORD_KEY_VERSION:
    retentionTestKeys.AUTH_SECURITY_RECORD.keyVersion,
};

export function useAccountLifecycleIntegrationFixture(sandboxName: string) {
  let previousEnv: Partial<Record<keyof typeof retainedVaultEnv, string | undefined>>;
  let app: INestApplication;
  let prisma: PrismaService;
  // RRPD verification reads; the app's runtime role cannot read RRPD tables.
  let adminPrisma: PrismaClient;
  let authSessionService: AuthSessionService;
  let retentionSweepScheduler: RetentionSweepScheduler;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    previousEnv = Object.fromEntries(
      Object.keys(retainedVaultEnv).map((key) => [
        key,
        process.env[key as keyof typeof retainedVaultEnv],
      ]),
    );
    Object.assign(process.env, retainedVaultEnv);
    const sandbox = await createIntegrationDatabaseSandbox(sandboxName);
    cleanupDb = sandbox.cleanup;
    adminPrisma = createIntegrationAdminPrisma(sandbox);
    const integration = await createIntegrationApp();
    closeApp = async () => {
      await integration.app.close();
      await adminPrisma.$disconnect();
    };
    app = integration.app;
    prisma = integration.prisma;
    authSessionService = integration.app.get(AuthSessionService);
    retentionSweepScheduler = integration.app.get(RetentionSweepScheduler);
    httpServer = integration.app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    if (closeApp) await closeApp();
    if (cleanupDb) await cleanupDb();
    for (const key of Object.keys(retainedVaultEnv) as Array<keyof typeof retainedVaultEnv>) {
      const previous = previousEnv[key];
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    // Tests seed the same members again, so what one test counted for a member does not go on in the next.
    app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
    await seedBaseSeasonFixtures(prisma);
  });

  async function seedVerifiedUser(input: {
    userId: string;
    email: string;
    nickname: string;
    withParticipant?: boolean;
  }) {
    const now = await prisma.getDatabaseNow();
    const passwordHash = await hashPassword('Pass1234');
    await prisma.userAccount.create({
      data: {
        id: input.userId,
        email: input.email,
        emailNormalized: input.email.toLowerCase(),
        emailVerifiedAt: new Date(now.getTime() - 24 * 60 * 60 * 1_000),
        passwordCredential: { create: { passwordHash } },
        profileBasics: { create: { gender: 'M', campus: 'CHUNCHEON' } },
      },
    });
    await prisma.userDisplayIdentity.create({
      data: {
        userId: input.userId,
        nickname: input.nickname,
        nicknameNormalized: input.nickname,
      },
    });
    await prisma.userAcademicIdentity.create({
      data: { userId: input.userId, collegeCode: 'CHUNCHEON_ARTS_ENGINEERING', birthYear: 2002 },
    });

    if (!input.withParticipant) return;
    const registeredAt = new Date(now.getTime() - 24 * 60 * 60 * 1_000);
    await prisma.seasonParticipant.create({
      data: {
        id: `${input.userId}-participant`,
        seasonId: 'season-integration',
        userId: input.userId,
        participationIntent: 'REGISTERED',
        registeredAt,
        dormitoryId: 'dasan',
        dormitorySelectionState: 'ASSIGNED',
        participantStatus: 'ACTIVE',
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
        joinedAt: now,
        activatedAt: now,
      },
    });
    await prisma.seasonParticipantProfile.create({
      data: {
        participantId: `${input.userId}-participant`,
        nicknameSnapshot: input.nickname,
        nicknameNormalizedSnapshot: input.nickname,
        ...toCompleteLifestyleColumnData(DEFAULT_LIFESTYLE),
        intro: `${input.nickname} 시즌 소개`,
      },
    });
    await prisma.seasonParticipantProfileHistory.create({
      data: {
        participantId: `${input.userId}-participant`,
        seasonId: 'season-integration',
        source: 'SEASON_REGISTRATION',
        nicknameSnapshot: input.nickname,
        nicknameNormalizedSnapshot: input.nickname,
        ...toCompleteLifestyleColumnData(DEFAULT_LIFESTYLE),
        intro: `${input.nickname} 시즌 소개`,
        registeredAtSnapshot: registeredAt,
      },
    });
  }

  async function issueAccessToken(userId: string, email: string) {
    return (await authSessionService.issueAuthResult(userId, email, false)).accessToken;
  }

  async function seedRegistrationReadyDraftUser(input: {
    userId: string;
    email: string;
    nickname: string;
    participantId: string;
  }) {
    const now = await prisma.getDatabaseNow();
    await seedVerifiedUser(input);
    await prisma.seasonParticipant.create({
      data: {
        id: input.participantId,
        seasonId: 'season-integration',
        userId: input.userId,
        participationIntent: 'UNDECIDED',
        dormitoryId: 'dasan',
        dormitorySelectionState: 'SELECTED',
        participantStatus: 'DRAFT',
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
        joinedAt: now,
      },
    });
    await prisma.seasonParticipantProfile.create({
      data: {
        participantId: input.participantId,
        nicknameSnapshot: input.nickname,
        nicknameNormalizedSnapshot: input.nickname,
        ...toCompleteLifestyleColumnData(DEFAULT_LIFESTYLE),
        intro: `${input.nickname} 등록 준비 소개`,
        collegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
        grade: '3',
        mbti: 'INTJ',
        birthYear: 2002,
      },
    });
  }

  return {
    get app() {
      return app;
    },
    get prisma() {
      return prisma;
    },
    get adminPrisma() {
      return adminPrisma;
    },
    get retentionSweepScheduler() {
      return retentionSweepScheduler;
    },
    get httpServer() {
      return httpServer;
    },
    seedVerifiedUser,
    issueAccessToken,
    seedRegistrationReadyDraftUser,
  };
}
