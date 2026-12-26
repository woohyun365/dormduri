import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resolveIntegrationCaseOwners } from '#api-test/integration/_support/integration-case-owners.js';
import { cleanupIntegrationTestResources } from '#api-test/integration/_support/integration-suite.js';
import type { PrismaClient } from '@repo/database/client';
import {
  parseRetainedAcademicIdentityAuditPayload,
  parseRetainedMatchHistoryPayload,
  parseRetainedNicknameAuditPayload,
} from '@repo/retention-data-access';
import { PrismaService, RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import {
  activateThreadRetentionJobsForArchivedThreads,
  retryDueArchiveJobs,
} from '#compliance/retention/archive-jobs/archive-job-runner.service.js';
import { claimDueDeletionArchiveJobs } from '#compliance/retention/archive-jobs/archive-job.repository.js';
import { createDeletionArchiveJobsTx } from '#compliance/retention/archive-jobs/create-deletion-archive-jobs.command.js';
import { AccountIdentifierSourceRegistry } from '#compliance/retention/retained-identities/account-identifier-source.port.js';
import { createRetainedIdentityOwner } from '#compliance/retention/retained-identities/retained-identity.service.js';
import { runRetentionDisposalTask } from '#compliance/retention/application/retention-disposal-runner.js';
import { RETENTION_CORE_DISPOSAL_TASKS } from '#compliance/retention/application/retention-core-disposal.tasks.js';
import type { RetentionTaskName } from '#compliance/retention/catalogue/retention-catalogue.types.js';
import { createChatRetentionTargetHandlers } from '#matching/chat/retention/chat-retention-targets.js';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import { createStaticRetentionVaultSealKeyring } from '#compliance/retention/config/retention-keys.js';
import { retainVaultPayloadTx } from '#compliance/retention/vault/retained-vault.service.js';
import { ensureRetentionCaseTx } from '#compliance/retention/vault/retention-case.repository.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createRetentionTestKey,
  createRetentionTestOpenKeyring,
  openRetainedVaultObjectForTest,
} from '#api-test/integration/_support/retention-test-keys.js';
import { expectPrismaQueryBudget } from '#api-test/integration/_support/integration-query-budget.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';

export type RetentionCaseOwner =
  'retained-identities' | 'archive-jobs' | 'vault' | 'thread-retention';

export function registerRetentionCases(
  ownerInput: RetentionCaseOwner | readonly RetentionCaseOwner[],
) {
  const { owners, label } = resolveIntegrationCaseOwners(ownerInput);
  describe(`RetainedIdentity integration — ${label}`, () => {
    // Role clients follow production: general fixtures use runtime, RRPD calls use the
    // retention worker, and RRPD fixtures or verification reads use the admin client so
    // app grants stay under test.
    let prisma: PrismaService;
    let retentionPrisma: RetentionWorkerPrismaService;
    // Archive handlers that the owner modules registered in the app graph (production wiring).
    let targetHandlers: RetentionTargetHandlerRegistry;
    // The account identifier source that the app registered (production wiring).
    let accountIdentifiers: AccountIdentifierSourceRegistry;
    let adminPrisma: PrismaClient;
    let closeApp: (() => Promise<void>) | null = null;
    let cleanupDb: (() => Promise<void>) | null = null;
    // The API seals with the public keys; the test opens with the private keys (data-retention.md DR-R24).
    const identifierSealKey = createRetentionTestKey('integration-v1').sealKey;
    const chatBodyKey = createRetentionTestKey('chat-integration-v1');
    const vaultKeys = {
      NICKNAME_AUDIT: createRetentionTestKey('nickname-integration-v1'),
      ACADEMIC_IDENTITY_AUDIT: createRetentionTestKey('academic-integration-v1'),
      SEASON_PROFILE_HISTORY: createRetentionTestKey('profile-history-integration-v1'),
      MATCH_HISTORY: createRetentionTestKey('match-history-integration-v1'),
      AUTH_SECURITY_RECORD: createRetentionTestKey('auth-record-integration-v1'),
    };
    const retainedVaultKeyring = createStaticRetentionVaultSealKeyring({
      CHAT_BODY: chatBodyKey.sealKey,
      NICKNAME_AUDIT: vaultKeys.NICKNAME_AUDIT.sealKey,
      ACADEMIC_IDENTITY_AUDIT: vaultKeys.ACADEMIC_IDENTITY_AUDIT.sealKey,
      SEASON_PROFILE_HISTORY: vaultKeys.SEASON_PROFILE_HISTORY.sealKey,
      MATCH_HISTORY: vaultKeys.MATCH_HISTORY.sealKey,
      AUTH_SECURITY_RECORD: vaultKeys.AUTH_SECURITY_RECORD.sealKey,
    });
    const vaultOpenKeyring = createRetentionTestOpenKeyring(Object.values(vaultKeys));

    beforeAll(async () => {
      const sandbox = await createIntegrationDatabaseSandbox('retention_integration');
      cleanupDb = sandbox.cleanup;

      adminPrisma = createIntegrationAdminPrisma(sandbox);
      const { app, prisma: prismaService } = await createIntegrationApp();
      closeApp = async () => {
        await app.close();
        await adminPrisma.$disconnect();
      };
      prisma = prismaService;
      retentionPrisma = app.get(RetentionWorkerPrismaService);
      targetHandlers = app.get(RetentionTargetHandlerRegistry);
      accountIdentifiers = app.get(AccountIdentifierSourceRegistry);
    });

    afterAll(async () => {
      await cleanupIntegrationTestResources({
        closeApp,
        cleanupDatabase: cleanupDb,
      });
    });

    // Runs one retention core disposal task the way the retention sweep does, on the retention worker connection.
    async function runCoreDisposal(task: RetentionTaskName, now: Date) {
      const found = RETENTION_CORE_DISPOSAL_TASKS.find((candidate) => candidate.name === task);
      if (!found) throw new Error(`disposal task ${task} required`);
      return runRetentionDisposalTask(retentionPrisma, found, {
        now,
        runDeadlineMs: Date.now() + 60_000,
      });
    }

    function disposalRecord(task: RetentionTaskName, kstDate: string) {
      return adminPrisma.dataDisposalRecord.findUnique({
        where: { task_disposalDate: { task, disposalDate: new Date(`${kstDate}T00:00:00.000Z`) } },
        select: { deletedCount: true, batchCount: true, oldestBasisAt: true },
      });
    }

    beforeEach(async () => {
      await truncateIntegrationSchema(prisma);
      await seedBaseSeasonFixtures(prisma);
      await seedRegisteredAssignedParticipant(prisma, {
        userId: 'user-a',
        participantId: 'participant-a',
        email: 'user-a@kangwon.ac.kr',
        nickname: '유저가',
      });
    });

    if (owners.has('retained-identities')) {
      it('일반 탈퇴 retained identity는 identifier anchor만 만들고 profile history는 자동 생성하지 않는다', async () => {
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        const historyCountBeforeRetention = await prisma.seasonParticipantProfileHistory.count({
          where: { participantId: 'participant-a' },
        });

        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'USER',
              note: '일반 탈퇴 테스트',
            },
          },
        });

        expect(retainedIdentity.displayLabel).toBe('탈퇴한 사용자');
        expect(retainedIdentity.originalUserId).toBe('user-a');
        expect(retainedIdentity.retentionCaseReason).toBe('ACCOUNT_DELETION');
        expect(retainedIdentity.emailHash).toHaveLength(64);
        await expect(
          adminPrisma.retainedIdentityHold.findFirst({
            where: { retainedIdentityId: retainedIdentity.id, holdReason: 'ACCOUNT_DELETION' },
            include: { retentionCase: true },
          }),
        ).resolves.toMatchObject({
          holdUntil: new Date('2026-05-16T23:00:00.000Z'),
          retentionCase: { reason: 'ACCOUNT_DELETION' },
        });
        expect(retainedIdentity.identifierKeyVersion).toBe('integration-v1');
        expect(retainedIdentity.encryptedIdentifierPayload).toMatchObject({
          schemaVersion: 2,
          algorithm: 'x25519-hkdf-sha256-aes-256-gcm',
          keyVersion: 'integration-v1',
        });

        await expect(
          prisma.seasonParticipantProfileHistory.count({
            where: { participantId: 'participant-a' },
          }),
        ).resolves.toBe(historyCountBeforeRetention);
      });
    }

    if (owners.has('archive-jobs')) {
      it('ArchiveJob due claim은 bounded batch와 lease로 중복 claim을 막는다', async () => {
        const now = new Date('2029-05-12T00:00:00.000Z');
        const leaseUntil = new Date('2029-05-12T00:01:00.000Z');

        await adminPrisma.archiveJob.createMany({
          data: [
            {
              id: 'archive-claim-1',
              target: 'NICKNAME_AUDIT',
              status: 'PENDING',
              nextRunAt: new Date('2029-05-11T00:00:00.000Z'),
            },
            {
              id: 'archive-claim-2',
              target: 'ACADEMIC_IDENTITY_AUDIT',
              status: 'PENDING',
              nextRunAt: new Date('2029-05-11T00:00:01.000Z'),
            },
          ],
        });

        const [firstClaim, secondClaim] = await expectPrismaQueryBudget(
          retentionPrisma,
          'retention archive due claim race',
          () =>
            Promise.all([
              claimDueDeletionArchiveJobs(retentionPrisma, now, {
                batchSize: 1,
                claimLeaseMs: 60_000,
              }),
              claimDueDeletionArchiveJobs(retentionPrisma, now, {
                batchSize: 1,
                claimLeaseMs: 60_000,
              }),
            ]),
          { maxQueries: 8 },
        );

        const claimedIds = [...firstClaim, ...secondClaim].map((job) => job.id).sort();
        expect(claimedIds).toEqual(['archive-claim-1', 'archive-claim-2']);
        expect(new Set(claimedIds).size).toBe(2);

        const claimedJobs = await adminPrisma.archiveJob.findMany({
          where: { id: { in: claimedIds } },
          select: { id: true, status: true, nextRunAt: true, lastAttemptAt: true },
          orderBy: { id: 'asc' },
        });
        expect(claimedJobs).toEqual([
          {
            id: 'archive-claim-1',
            status: 'RETRY_SCHEDULED',
            nextRunAt: leaseUntil,
            lastAttemptAt: now,
          },
          {
            id: 'archive-claim-2',
            status: 'RETRY_SCHEDULED',
            nextRunAt: leaseUntil,
            lastAttemptAt: now,
          },
        ]);
      });
    }

    if (owners.has('retained-identities')) {
      it('legal hold가 있으면 일반 삭제 대신 LEGAL_HOLD retained identity로 분류한다', async () => {
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });

        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt: new Date('2026-05-12T00:00:00.000Z'),
          legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'ADMIN',
              note: '수사기관 보존',
            },
          },
        });

        expect(retainedIdentity.retentionCaseReason).toBe('LEGAL_HOLD');
        expect(retainedIdentity.legalHoldReason).toBe('LAW_ENFORCEMENT_REQUEST');
        await expect(
          adminPrisma.retainedIdentityHold.findFirst({
            where: { retainedIdentityId: retainedIdentity.id, holdReason: 'LEGAL_HOLD' },
            include: { retentionCase: true },
          }),
        ).resolves.toMatchObject({
          holdUntil: null,
          retentionCase: { legalHoldReason: 'LAW_ENFORCEMENT_REQUEST' },
        });
      });
    }

    if (owners.has('retained-identities')) {
      it('5일 anchor 폐기 전 신고 신호가 생기면 REPORT_REVIEW 보존으로 승격하고 열린 hold가 anchor를 남긴다', async () => {
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const deletedAt = new Date('2026-05-12T00:00:00.000Z');

        const initial = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'USER',
              note: '정상 탈퇴',
            },
          },
        });
        expect(initial.retentionCaseReason).toBe('ACCOUNT_DELETION');
        await expect(
          adminPrisma.retainedIdentityHold.findFirst({
            where: { retainedIdentityId: initial.id, holdReason: 'ACCOUNT_DELETION' },
          }),
        ).resolves.toMatchObject({ holdUntil: new Date('2026-05-16T23:00:00.000Z') });

        const upgraded = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          reportOpen: true,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'SYSTEM',
              note: '5일 anchor 폐기 전 신고 접수',
            },
          },
        });

        expect(upgraded.id).toBe(initial.id);
        expect(upgraded.retentionCaseReason).toBe('REPORT_REVIEW');
        await expect(
          adminPrisma.retainedIdentityHold.findFirst({
            where: { retainedIdentityId: upgraded.id, holdReason: 'REPORT_REVIEW' },
          }),
        ).resolves.toMatchObject({ holdUntil: new Date('2029-05-11T00:00:00.000Z') });
        await expect(
          adminPrisma.retainedIdentity.findUniqueOrThrow({
            where: { id: upgraded.id },
            select: { disposeAfter: true },
          }),
        ).resolves.toEqual({ disposeAfter: new Date('2029-05-11T00:00:00.000Z') });

        const afterFiveDays = await runCoreDisposal(
          'retained-identity-anchor',
          new Date('2026-05-18T00:00:00.000Z'),
        );
        expect(afterFiveDays.disposedCount).toBe(0);
        await expect(
          adminPrisma.retainedIdentity.count({ where: { id: upgraded.id } }),
        ).resolves.toBe(1);
      });
    }

    if (owners.has('vault')) {
      it('정상 탈퇴 anchor는 5일 경계에서 행째 지워지고 같은 문장이 파기 기록을 1 늘리며 주인 없는 case도 지워진다', async () => {
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt: new Date('2026-05-12T00:00:00.000Z'),
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'USER',
              note: '만료 처리 테스트',
            },
          },
        });
        await prisma.userAccount.update({
          where: { id: 'user-a' },
          data: {
            email: 'deleted+user-a@deleted.local',
            emailNormalized: 'deleted+user-a@deleted.local',
            deletedAt: new Date('2026-05-12T00:00:00.000Z'),
          },
        });
        await prisma.userPasswordCredential.deleteMany({ where: { userId: 'user-a' } });
        const { retentionCaseId } = await adminPrisma.retainedIdentityHold.findFirstOrThrow({
          where: { retainedIdentityId: retainedIdentity.id },
          select: { retentionCaseId: true },
        });

        const beforeBoundary = await runCoreDisposal(
          'retained-identity-anchor',
          new Date('2026-05-16T22:59:59.999Z'),
        );
        expect(beforeBoundary.disposedCount).toBe(0);
        await expect(
          adminPrisma.retainedIdentity.count({ where: { id: retainedIdentity.id } }),
        ).resolves.toBe(1);

        const atBoundary = await runCoreDisposal(
          'retained-identity-anchor',
          new Date('2026-05-16T23:00:00.000Z'),
        );
        expect(atBoundary).toMatchObject({
          disposedCount: 1,
          batchCount: 1,
          oldestDueAt: null,
          stoppedBy: 'drained',
        });
        await expect(
          adminPrisma.retainedIdentity.findUnique({ where: { id: retainedIdentity.id } }),
        ).resolves.toBeNull();
        await expect(
          adminPrisma.retainedIdentityHold.count({
            where: { retainedIdentityId: retainedIdentity.id },
          }),
        ).resolves.toBe(0);
        // 2026-05-16T23:00Z is 2026-05-17 08:00 in KST.
        await expect(disposalRecord('retained-identity-anchor', '2026-05-17')).resolves.toEqual({
          deletedCount: 1,
          batchCount: 1,
          oldestBasisAt: new Date('2026-05-16T23:00:00.000Z'),
        });
        await expect(
          adminPrisma.retentionAccessLog.count({
            where: { retainedIdentityId: retainedIdentity.id },
          }),
        ).resolves.toBe(0);

        const cases = await runCoreDisposal('retention-case', new Date('2026-05-16T23:00:00.000Z'));
        expect(cases.disposedCount).toBe(1);
        await expect(
          adminPrisma.retentionCase.count({ where: { id: retentionCaseId } }),
        ).resolves.toBe(0);
        await expect(disposalRecord('retention-case', '2026-05-17')).resolves.toMatchObject({
          deletedCount: 1,
        });

        await expect(
          owner.createRetainedIdentitySnapshot({
            userId: 'user-a',
            deletedAt: new Date('2026-05-12T00:00:00.000Z'),
            reportOpen: true,
            metadata: {
              schemaVersion: 1,
              request: {
                requestedBy: 'SYSTEM',
                note: 'anchor 폐기 후 늦은 신고',
              },
            },
          }),
        ).rejects.toThrow('anchor disposed');
      });
    }

    if (owners.has('vault')) {
      it('기한이 지난 vault 객체는 행째 지워지고 작업마다 파기 기록을 남기며 끝없는 hold의 객체는 남는다', async () => {
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'USER',
              note: 'vault payload 만료 처리 테스트',
            },
          },
        });

        const retainedVaultObject = await retentionPrisma.runSerializableTransaction(async (tx) => {
          const retentionCase = await ensureRetentionCaseTx(tx, {
            reason: 'ACCOUNT_DELETION',
            triggerUserId: 'user-a',
            triggerRetainedIdentityId: retainedIdentity.id,
            sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
            sourceId: 'nickname-disposal-test',
            retentionHoldUntil: new Date('2026-05-16T23:00:00.000Z'),
            metadata: { test: 'vault payload disposal' },
          });

          return retainVaultPayloadTx(
            tx,
            {
              target: 'NICKNAME_AUDIT_EVENT',
              sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
              sourceId: 'nickname-disposal-test',
              subjectUserId: 'user-a',
              subjectRetainedIdentityId: retainedIdentity.id,
              subjectRole: 'USER',
              keyPurpose: 'NICKNAME_AUDIT',
              payloadSchemaVersion: 1,
              plaintext: {
                schemaVersion: 1,
                previousNickname: '유저가',
                nextNickname: '유저가-변경',
              },
              aad: 'dormduri:test:nickname-disposal-test',
              retainedAt: deletedAt,
              retentionCaseId: retentionCase.id,
              holdReason: 'ACCOUNT_DELETION',
              holdUntil: new Date('2026-05-16T23:00:00.000Z'),
            },
            { keyring: retainedVaultKeyring },
          );
        });
        const endlessVaultObject = await retentionPrisma.runSerializableTransaction(async (tx) => {
          const legalCase = await ensureRetentionCaseTx(tx, {
            reason: 'LEGAL_HOLD',
            triggerUserId: 'user-a',
            triggerRetainedIdentityId: retainedIdentity.id,
            sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
            sourceId: 'nickname-endless-test',
            legalHoldReason: 'ADMIN_LEGAL_REVIEW',
            metadata: { test: 'vault payload endless hold' },
          });

          return retainVaultPayloadTx(
            tx,
            {
              target: 'NICKNAME_AUDIT_EVENT',
              sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
              sourceId: 'nickname-endless-test',
              subjectUserId: 'user-a',
              subjectRetainedIdentityId: retainedIdentity.id,
              subjectRole: 'USER',
              keyPurpose: 'NICKNAME_AUDIT',
              payloadSchemaVersion: 1,
              plaintext: {
                schemaVersion: 1,
                previousNickname: '유저가',
                nextNickname: '유저가-보존',
              },
              aad: 'dormduri:test:nickname-endless-test',
              retainedAt: deletedAt,
              retentionCaseId: legalCase.id,
              holdReason: 'LEGAL_HOLD',
              holdUntil: null,
            },
            { keyring: retainedVaultKeyring },
          );
        });

        const retainedBefore = await adminPrisma.retainedVaultObject.findUniqueOrThrow({
          where: { id: retainedVaultObject.id },
        });
        expect(retainedBefore).toMatchObject({
          target: 'NICKNAME_AUDIT_EVENT',
          state: 'RETAINED',
          keyVersion: 'nickname-integration-v1',
        });
        expect(retainedBefore.encryptedPayload).not.toBeNull();
        expect(retainedBefore.payloadDigest).toHaveLength(64);

        const caseIds = [
          ...new Set(
            [
              ...(await adminPrisma.retainedIdentityHold.findMany({
                where: { retainedIdentityId: retainedIdentity.id },
                select: { retentionCaseId: true },
              })),
              ...(await adminPrisma.retainedVaultObjectHold.findMany({
                where: { retainedVaultObjectId: retainedVaultObject.id },
                select: { retentionCaseId: true },
              })),
            ].map((hold) => hold.retentionCaseId),
          ),
        ];
        const now = new Date('2026-05-18T00:00:00.000Z');

        await expect(runCoreDisposal('retained-vault-object', now)).resolves.toMatchObject({
          disposedCount: 1,
        });
        await expect(runCoreDisposal('retained-identity-anchor', now)).resolves.toMatchObject({
          disposedCount: 1,
        });
        await expect(runCoreDisposal('retention-case', now)).resolves.toMatchObject({
          disposedCount: caseIds.length,
        });

        await expect(
          adminPrisma.retainedVaultObject.findUnique({ where: { id: retainedVaultObject.id } }),
        ).resolves.toBeNull();
        await expect(
          adminPrisma.retainedVaultObjectHold.count({
            where: { retainedVaultObjectId: retainedVaultObject.id },
          }),
        ).resolves.toBe(0);
        await expect(
          adminPrisma.retentionCase.count({ where: { id: { in: caseIds } } }),
        ).resolves.toBe(0);
        await expect(disposalRecord('retained-vault-object', '2026-05-18')).resolves.toEqual({
          deletedCount: 1,
          batchCount: 1,
          oldestBasisAt: new Date('2026-05-16T23:00:00.000Z'),
        });
        await expect(
          disposalRecord('retained-identity-anchor', '2026-05-18'),
        ).resolves.toMatchObject({ deletedCount: 1 });
        await expect(disposalRecord('retention-case', '2026-05-18')).resolves.toMatchObject({
          deletedCount: caseIds.length,
        });
        await expect(
          adminPrisma.retentionAccessLog.count({
            where: { retainedVaultObjectId: retainedVaultObject.id },
          }),
        ).resolves.toBe(0);

        // The endless hold keeps its object and its case; only the anchor link went with the anchor.
        await expect(
          adminPrisma.retainedVaultObject.findUniqueOrThrow({
            where: { id: endlessVaultObject.id },
            include: { holds: true },
          }),
        ).resolves.toMatchObject({
          state: 'RETAINED',
          disposeAfter: null,
          subjectRetainedIdentityId: null,
          holds: [expect.objectContaining({ holdReason: 'LEGAL_HOLD', holdUntil: null })],
        });
      });
    }

    if (owners.has('thread-retention')) {
      it('계정 삭제 archive job 생성은 target별 ArchiveJob row를 만들고, 미archive thread의 THREAD_RETENTION은 대기 상태로 남긴다.', async () => {
        await seedRegisteredAssignedParticipant(prisma, {
          userId: 'user-b',
          participantId: 'participant-b',
          email: 'user-b@kangwon.ac.kr',
          nickname: '유저나',
        });

        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'SYSTEM',
              note: 'archive job 생성 테스트',
            },
          },
        });

        await prisma.seasonMatchHistoryEntry.create({
          data: {
            id: 'history-a-b',
            seasonId: 'season-integration',
            viewerParticipantId: 'participant-a',
            counterpartParticipantId: 'participant-b',
            pairKey: 'participant-a:participant-b',
            entryType: 'MATCH',
            entryResult: 'MATCHED_SUCCESS',
            viewerRequested: true,
            counterpartNicknameSnapshot: '유저나',
            matchedAt: new Date('2026-05-01T00:00:00.000Z'),
            finalizedAt: new Date('2026-05-02T00:00:00.000Z'),
          },
        });

        await prisma.conversationThread.create({
          data: {
            id: 'thread-a-b',
            seasonId: 'season-integration',
            pairKey: 'participant-a:participant-b',
            participantAId: 'participant-a',
            participantBId: 'participant-b',
            openedByParticipantId: 'participant-a',
            threadKind: 'DIRECT',
            status: 'OPEN',
            messages: {
              create: {
                id: 'message-a-b',
                senderParticipantId: 'participant-a',
                body: '수동 검토가 필요한 대화 본문',
                sentAt: new Date('2026-05-01T01:00:00.000Z'),
              },
            },
          },
        });

        const result = await retentionPrisma.runSerializableTransaction((tx) =>
          createDeletionArchiveJobsTx(tx, {
            retainedIdentityId: retainedIdentity.id,
            userId: 'user-a',
            deletedAt,
            authSubjectKey: 'v1:integration-subject',
          }),
        );

        expect(result.createdCount).toBe(6);

        const jobs = await adminPrisma.archiveJob.findMany({
          where: { retainedIdentityId: retainedIdentity.id },
          orderBy: { target: 'asc' },
        });
        expect(jobs.map((job) => job.target)).toEqual(
          expect.arrayContaining([
            'ACADEMIC_IDENTITY_AUDIT',
            'AUTH_SECURITY_RECORD',
            'MATCH_HISTORY',
            'NICKNAME_AUDIT',
            'SEASON_PROFILE_HISTORY',
            'THREAD_RETENTION',
          ]),
        );

        const jobByTarget = new Map(jobs.map((job) => [job.target, job]));
        expect(jobByTarget.get('SEASON_PROFILE_HISTORY')).toMatchObject({
          userId: 'user-a',
          participantId: 'participant-a',
          seasonId: 'season-integration',
        });
        expect(jobByTarget.get('MATCH_HISTORY')).toMatchObject({
          userId: 'user-a',
          matchHistoryEntryId: 'history-a-b',
          seasonId: 'season-integration',
        });
        expect(jobByTarget.get('THREAD_RETENTION')).toMatchObject({
          userId: 'user-a',
          threadId: 'thread-a-b',
          status: 'WAITING_CONDITION',
          manualReviewRequired: false,
          lastErrorCode: null,
        });
        expect(jobByTarget.get('NICKNAME_AUDIT')).toMatchObject({
          userId: 'user-a',
          retainedIdentityId: retainedIdentity.id,
          status: 'PENDING',
        });
        expect(jobByTarget.get('ACADEMIC_IDENTITY_AUDIT')).toMatchObject({
          userId: 'user-a',
          retainedIdentityId: retainedIdentity.id,
          status: 'PENDING',
        });
        // No identity link review date: the chat identity link review is gone with the review jobs.
        expect(jobByTarget.get('THREAD_RETENTION')?.payload).toEqual({
          schemaVersion: 1,
          source: 'ACCOUNT_DELETE',
          target: 'THREAD_RETENTION',
          retentionMode: 'CHAT_THREAD_ARCHIVE',
          deletedAt: '2026-05-12T00:00:00.000Z',
          waitingFor: 'THREAD_ARCHIVED',
        });
      });
    }

    if (owners.has('archive-jobs')) {
      it('archive sweep은 nickname/profile/match history 원문을 RRPD vault로 옮기고 hot row를 최소화한다', async () => {
        await seedRegisteredAssignedParticipant(prisma, {
          userId: 'user-b',
          participantId: 'participant-b',
          email: 'user-b@kangwon.ac.kr',
          nickname: '유저나',
        });

        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        const archiveNow = new Date('2026-05-13T00:00:00.000Z');
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'SYSTEM',
              note: 'profile/match/nickname archive 처리 테스트',
            },
          },
        });

        await prisma.userDisplayIdentityNicknameChangeEvent.create({
          data: {
            id: 'nickname-event-a',
            userId: 'user-a',
            source: 'USER_SELF',
            reason: 'USER_REQUEST',
            actorType: 'USER',
            actorId: 'user-a',
            previousNickname: '이전A',
            previousNicknameNormalized: '이전a',
            nextNickname: '유저가',
            nextNicknameNormalized: '유저a',
            changedAt: new Date('2026-05-01T00:00:00.000Z'),
          },
        });
        await prisma.userAcademicIdentityChangeEvent.create({
          data: {
            id: 'academic-event-a',
            userId: 'user-a',
            source: 'USER_SELF',
            reason: 'ACADEMIC_CYCLE_ALLOWANCE',
            actorType: 'USER',
            actorId: 'user-a',
            previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
            nextCollegeCode: 'CHUNCHEON_NURSING',
            previousBirthYear: 2002,
            nextBirthYear: 2002,
            changedAt: new Date('2026-05-01T00:10:00.000Z'),
          },
        });

        await prisma.seasonMatchHistoryEntry.createMany({
          data: [
            {
              id: 'history-a-viewer',
              seasonId: 'season-integration',
              viewerParticipantId: 'participant-a',
              counterpartParticipantId: 'participant-b',
              pairKey: 'participant-a:participant-b',
              entryType: 'MATCH',
              entryResult: 'MATCHED_SUCCESS',
              viewerRequested: true,
              matchScore: 87,
              viewerSmokingToleranceSnapshot: 'NO_ONLY',
              viewerBedtimeSnapshot: 'BETWEEN_22_24',
              viewerWakeTimeSnapshot: 'BETWEEN_07_08',
              viewerRelationshipStyleSnapshot: 'CLOSE',
              counterpartBedtimeSnapshot: 'BETWEEN_22_24',
              counterpartCleanLevelSnapshot: 'WEEKLY_3_UP',
              counterpartNicknameSnapshot: '유저나',
              matchedAt: new Date('2026-05-01T00:00:00.000Z'),
              finalizedAt: new Date('2026-05-02T00:00:00.000Z'),
            },
            {
              id: 'history-a-counterpart',
              seasonId: 'season-integration',
              viewerParticipantId: 'participant-b',
              counterpartParticipantId: 'participant-a',
              pairKey: 'participant-a:participant-b',
              entryType: 'MATCH',
              entryResult: 'MATCHED_SUCCESS',
              viewerRequested: false,
              matchScore: 91,
              viewerSmokingToleranceSnapshot: 'ANY',
              viewerBedtimeSnapshot: 'AFTER_02',
              viewerWakeTimeSnapshot: 'AFTER_10',
              viewerRelationshipStyleSnapshot: 'CASUAL',
              counterpartBedtimeSnapshot: 'BETWEEN_22_24',
              counterpartWakeTimeSnapshot: 'BETWEEN_07_08',
              counterpartSleepHabitSnapshot: 'NONE',
              counterpartCleanLevelSnapshot: 'WEEKLY_3_UP',
              counterpartNicknameSnapshot: '유저가',
              matchedAt: new Date('2026-05-01T00:00:00.000Z'),
              finalizedAt: new Date('2026-05-02T00:00:00.000Z'),
            },
          ],
        });

        await retentionPrisma.runSerializableTransaction((tx) =>
          createDeletionArchiveJobsTx(tx, {
            retainedIdentityId: retainedIdentity.id,
            userId: 'user-a',
            deletedAt,
            authSubjectKey: 'v1:integration-subject',
          }),
        );

        expect(Object.keys(targetHandlers.archiveHandlers()).sort()).toEqual([
          'ACADEMIC_IDENTITY_AUDIT',
          'AUTH_SECURITY_RECORD',
          'MATCH_HISTORY',
          'NICKNAME_AUDIT',
          'SEASON_PROFILE_HISTORY',
          'THREAD_RETENTION',
        ]);
        const sweep = await retryDueArchiveJobs(
          retentionPrisma,
          archiveNow,
          targetHandlers.archiveHandlers(),
          { keyring: retainedVaultKeyring },
        );
        expect(sweep.manualReviewCount).toBe(0);
        expect(sweep.succeededCount).toBe(6);

        const nicknameEvent = await prisma.userDisplayIdentityNicknameChangeEvent.findUniqueOrThrow(
          {
            where: { id: 'nickname-event-a' },
          },
        );
        expect(nicknameEvent).toMatchObject({
          retainedIdentityId: retainedIdentity.id,
          previousNickname: '탈퇴한 사용자',
          nextNickname: '탈퇴한 사용자',
          actorId: null,
          redactionReason: 'ACCOUNT_DELETION',
        });
        expect(nicknameEvent.redactedAt?.toISOString()).toBe(archiveNow.toISOString());
        expect(nicknameEvent.retainedVaultObjectId).not.toBeNull();

        const academicEvent = await prisma.userAcademicIdentityChangeEvent.findUniqueOrThrow({
          where: { id: 'academic-event-a' },
        });
        expect(academicEvent).toMatchObject({
          retainedIdentityId: retainedIdentity.id,
          previousCollegeCode: 'REDACTED',
          nextCollegeCode: 'REDACTED',
          previousBirthYear: 0,
          nextBirthYear: 0,
          actorId: null,
          redactionReason: 'ACCOUNT_DELETION',
        });
        expect(academicEvent.redactedAt?.toISOString()).toBe(archiveNow.toISOString());
        expect(academicEvent.retainedVaultObjectId).not.toBeNull();

        const profileHistory = await prisma.seasonParticipantProfileHistory.findFirstOrThrow({
          where: { participantId: 'participant-a' },
        });
        expect(profileHistory).toMatchObject({
          retainedIdentityId: retainedIdentity.id,
          nicknameSnapshot: '탈퇴한 사용자',
          bedtime: null,
          drinkingTolerance: null,
          intro: '',
          redactionReason: 'ACCOUNT_DELETION',
        });
        expect(profileHistory.redactedAt?.toISOString()).toBe(archiveNow.toISOString());
        expect(profileHistory.retainedVaultObjectId).not.toBeNull();

        const viewerEntry = await prisma.seasonMatchHistoryEntry.findUniqueOrThrow({
          where: { id: 'history-a-viewer' },
        });
        expect(viewerEntry).toMatchObject({
          viewerSmokingToleranceSnapshot: null,
          viewerBedtimeSnapshot: null,
          viewerWakeTimeSnapshot: null,
          counterpartNicknameSnapshot: '유저나',
          counterpartRedactedAt: null,
          matchScore: null,
        });
        expect(viewerEntry.viewerRedactedAt?.toISOString()).toBe(archiveNow.toISOString());

        const counterpartEntry = await prisma.seasonMatchHistoryEntry.findUniqueOrThrow({
          where: { id: 'history-a-counterpart' },
        });
        expect(counterpartEntry).toMatchObject({
          counterpartBedtimeSnapshot: null,
          counterpartWakeTimeSnapshot: null,
          counterpartSleepHabitSnapshot: null,
          counterpartNicknameSnapshot: '탈퇴한 사용자',
          viewerRedactedAt: null,
          matchScore: null,
        });
        expect(counterpartEntry.counterpartRedactedAt?.toISOString()).toBe(
          archiveNow.toISOString(),
        );

        const vaultObjects = await adminPrisma.retainedVaultObject.findMany({
          where: {
            subjectRetainedIdentityId: retainedIdentity.id,
            target: {
              in: ['NICKNAME_AUDIT_EVENT', 'SEASON_PROFILE_HISTORY', 'MATCH_HISTORY_ENTRY'],
            },
          },
          orderBy: [{ target: 'asc' }, { subjectRole: 'asc' }, { sourceId: 'asc' }],
          include: { holds: true },
        });
        expect(vaultObjects).toHaveLength(4);
        expect(vaultObjects).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              target: 'NICKNAME_AUDIT_EVENT',
              sourceId: 'nickname-event-a',
              subjectRole: 'USER',
              keyPurpose: 'NICKNAME_AUDIT',
              keyVersion: 'nickname-integration-v1',
            }),
            expect.objectContaining({
              target: 'SEASON_PROFILE_HISTORY',
              sourceId: profileHistory.id,
              subjectRole: 'PARTICIPANT',
              keyPurpose: 'SEASON_PROFILE_HISTORY',
              keyVersion: 'profile-history-integration-v1',
            }),
            expect.objectContaining({
              target: 'MATCH_HISTORY_ENTRY',
              sourceId: 'history-a-viewer',
              subjectRole: 'VIEWER',
              keyPurpose: 'MATCH_HISTORY',
              keyVersion: 'match-history-integration-v1',
            }),
            expect.objectContaining({
              target: 'MATCH_HISTORY_ENTRY',
              sourceId: 'history-a-counterpart',
              subjectRole: 'COUNTERPART',
              keyPurpose: 'MATCH_HISTORY',
              keyVersion: 'match-history-integration-v1',
            }),
          ]),
        );
        expect(vaultObjects.every((object) => object.encryptedPayload !== null)).toBe(true);
        expect(vaultObjects.every((object) => object.payloadDigest?.length === 64)).toBe(true);
        expect(
          vaultObjects.every((object) => object.holds[0]?.holdReason === 'ACCOUNT_DELETION'),
        ).toBe(true);

        const academicVaultObjects = await adminPrisma.retainedVaultObject.findMany({
          where: {
            subjectRetainedIdentityId: retainedIdentity.id,
            target: 'ACADEMIC_IDENTITY_AUDIT_EVENT',
          },
          include: { holds: true },
        });
        expect(academicVaultObjects).toEqual([
          expect.objectContaining({
            target: 'ACADEMIC_IDENTITY_AUDIT_EVENT',
            sourceId: 'academic-event-a',
            subjectRole: 'USER',
            keyPurpose: 'ACADEMIC_IDENTITY_AUDIT',
            keyVersion: 'academic-integration-v1',
          }),
        ]);
        expect(academicVaultObjects[0]?.encryptedPayload).not.toBeNull();
        expect(academicVaultObjects[0]?.payloadDigest).toHaveLength(64);
        expect(academicVaultObjects[0]?.holds[0]?.holdReason).toBe('ACCOUNT_DELETION');

        // Nickname and academic audit payloads hold the subject's own change only (schema version 2): no operator,
        // approval, report, case or sanction id (data-retention.md DR-R24).
        const nicknameVault = vaultObjects.find(
          (object) => object.target === 'NICKNAME_AUDIT_EVENT',
        );
        const academicVault = academicVaultObjects[0];
        if (!nicknameVault || !academicVault) {
          throw new Error('identity audit vault objects not found');
        }
        expect(nicknameVault.payloadSchemaVersion).toBe(2);
        expect(academicVault.payloadSchemaVersion).toBe(2);
        // Opened raw (no parser) so a stored field the parser would drop still shows here.
        const nicknamePayload = openRetainedVaultObjectForTest(
          vaultOpenKeyring,
          nicknameVault,
          (plaintext) => plaintext,
        );
        expect(parseRetainedNicknameAuditPayload(nicknamePayload)).toEqual(nicknamePayload);
        expect(nicknamePayload).toEqual({
          schemaVersion: 2,
          eventId: 'nickname-event-a',
          previousNickname: '이전A',
          nextNickname: '유저가',
          changedAt: '2026-05-01T00:00:00.000Z',
          changedBySubject: true,
        });
        const academicPayload = openRetainedVaultObjectForTest(
          vaultOpenKeyring,
          academicVault,
          (plaintext) => plaintext,
        );
        expect(parseRetainedAcademicIdentityAuditPayload(academicPayload)).toEqual(academicPayload);
        expect(academicPayload).toEqual({
          schemaVersion: 2,
          eventId: 'academic-event-a',
          previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
          nextCollegeCode: 'CHUNCHEON_NURSING',
          previousBirthYear: 2002,
          nextBirthYear: 2002,
          changedAt: '2026-05-01T00:10:00.000Z',
          changedBySubject: true,
        });
        for (const payload of [nicknamePayload, academicPayload]) {
          for (const field of [
            'actorId',
            'approvalReference',
            'moderationCaseId',
            'sanctionId',
            'reportId',
            'metadata',
          ]) {
            expect(payload).not.toHaveProperty(field);
          }
        }

        const matchLinks = await prisma.seasonMatchHistoryEntryRetentionLink.findMany({
          where: { retainedIdentityId: retainedIdentity.id },
          orderBy: [{ subjectRole: 'asc' }],
        });
        expect(matchLinks).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              matchHistoryEntryId: 'history-a-viewer',
              participantId: 'participant-a',
              subjectRole: 'VIEWER',
              redactionReason: 'ACCOUNT_DELETION',
            }),
            expect.objectContaining({
              matchHistoryEntryId: 'history-a-counterpart',
              participantId: 'participant-a',
              subjectRole: 'COUNTERPART',
              redactionReason: 'ACCOUNT_DELETION',
            }),
          ]),
        );

        const retainedIdentityB = await owner.createRetainedIdentitySnapshot({
          userId: 'user-b',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'SYSTEM',
              note: 'sequential counterpart deletion 처리 테스트',
            },
          },
        });
        await prisma.$executeRaw`
      INSERT INTO "ChatRealtimeOutboxEvent" (
        "id", "eventType", "schemaVersion", "threadId", "aggregateType", "aggregateId",
        "aggregateVersion", "payload", "roomKeys", "occurredAt", "availableAt",
        "publishAttempts", "createdAt", "updatedAt"
      )
      VALUES
        (
          ${'stale-message-created-1'}, ${'chat.message.created'}, ${1}, ${'thread-a-b-retention'},
          ${'conversation.message'}, ${'message-retention-1'}, ${1},
          ${JSON.stringify({ message: { id: 'message-retention-1', body: '원문 메시지 1' } })}::jsonb,
          ARRAY[${'user:user-a'}, ${'user:user-b'}],
          ${new Date('2026-05-01T01:00:00.000Z')}, ${new Date('2026-05-01T01:00:00.000Z')},
          ${0}, ${new Date('2026-05-01T01:00:00.000Z')}, ${new Date('2026-05-01T01:00:00.000Z')}
        ),
        (
          ${'stale-message-created-2'}, ${'chat.message.created'}, ${1}, ${'thread-a-b-retention'},
          ${'conversation.message'}, ${'message-retention-2'}, ${1},
          ${JSON.stringify({ message: { id: 'message-retention-2', body: '원문 메시지 2' } })}::jsonb,
          ARRAY[${'user:user-a'}, ${'user:user-b'}],
          ${new Date('2026-05-01T01:01:00.000Z')}, ${new Date('2026-05-01T01:01:00.000Z')},
          ${0}, ${new Date('2026-05-01T01:01:00.000Z')}, ${new Date('2026-05-01T01:01:00.000Z')}
        )
    `;

        await retentionPrisma.runSerializableTransaction((tx) =>
          createDeletionArchiveJobsTx(tx, {
            retainedIdentityId: retainedIdentityB.id,
            userId: 'user-b',
            deletedAt,
            authSubjectKey: 'v1:integration-subject',
          }),
        );

        const counterpartSweep = await retryDueArchiveJobs(
          retentionPrisma,
          archiveNow,
          targetHandlers.archiveHandlers(),
          { keyring: retainedVaultKeyring },
        );
        expect(counterpartSweep.manualReviewCount).toBe(0);
        expect(counterpartSweep.succeededCount).toBe(6);

        const allMatchLinks = await prisma.seasonMatchHistoryEntryRetentionLink.findMany({
          orderBy: [{ matchHistoryEntryId: 'asc' }, { subjectRole: 'asc' }],
        });
        expect(allMatchLinks).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              matchHistoryEntryId: 'history-a-viewer',
              retainedIdentityId: retainedIdentity.id,
              participantId: 'participant-a',
              subjectRole: 'VIEWER',
            }),
            expect.objectContaining({
              matchHistoryEntryId: 'history-a-viewer',
              retainedIdentityId: retainedIdentityB.id,
              participantId: 'participant-b',
              subjectRole: 'COUNTERPART',
            }),
            expect.objectContaining({
              matchHistoryEntryId: 'history-a-counterpart',
              retainedIdentityId: retainedIdentity.id,
              participantId: 'participant-a',
              subjectRole: 'COUNTERPART',
            }),
            expect.objectContaining({
              matchHistoryEntryId: 'history-a-counterpart',
              retainedIdentityId: retainedIdentityB.id,
              participantId: 'participant-b',
              subjectRole: 'VIEWER',
            }),
          ]),
        );
        expect(allMatchLinks).toHaveLength(4);

        const matchVaultObjects = await adminPrisma.retainedVaultObject.findMany({
          where: { target: 'MATCH_HISTORY_ENTRY' },
          orderBy: [{ sourceId: 'asc' }, { subjectRole: 'asc' }],
        });
        expect(matchVaultObjects).toHaveLength(4);
        expect(matchVaultObjects).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              sourceId: 'history-a-viewer',
              subjectRetainedIdentityId: retainedIdentity.id,
              subjectRole: 'VIEWER',
            }),
            expect.objectContaining({
              sourceId: 'history-a-viewer',
              subjectRetainedIdentityId: retainedIdentityB.id,
              subjectRole: 'COUNTERPART',
            }),
            expect.objectContaining({
              sourceId: 'history-a-counterpart',
              subjectRetainedIdentityId: retainedIdentity.id,
              subjectRole: 'COUNTERPART',
            }),
            expect.objectContaining({
              sourceId: 'history-a-counterpart',
              subjectRetainedIdentityId: retainedIdentityB.id,
              subjectRole: 'VIEWER',
            }),
          ]),
        );

        const viewerMatchVault = matchVaultObjects.find(
          (object) =>
            object.sourceId === 'history-a-viewer' &&
            object.subjectRetainedIdentityId === retainedIdentity.id &&
            object.subjectRole === 'VIEWER',
        );
        expect(viewerMatchVault).toBeDefined();
        if (!viewerMatchVault) {
          throw new Error('viewer match vault object not found');
        }

        const matchPayload = openRetainedVaultObjectForTest(
          vaultOpenKeyring,
          viewerMatchVault,
          parseRetainedMatchHistoryPayload,
        );
        expect(matchPayload.entry).not.toHaveProperty('threadClosedReason');
        expect(matchPayload.entry).not.toHaveProperty('threadClosedAt');
        expect(matchPayload.entry).not.toHaveProperty('hadConversation');
      });
    }

    if (owners.has('thread-retention')) {
      it('archive sweep은 숨긴 소개의 이력 사본에서 원문과 함께 숨긴 시각도 지운다', async () => {
        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        await prisma.seasonParticipantProfileHistory.updateMany({
          where: { participantId: 'participant-a' },
          data: { introHiddenAt: new Date('2026-05-01T00:00:00.000Z') },
        });
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: { requestedBy: 'SYSTEM', note: '숨긴 소개 archive 처리 테스트' },
          },
        });
        await retentionPrisma.runSerializableTransaction((tx) =>
          createDeletionArchiveJobsTx(tx, {
            retainedIdentityId: retainedIdentity.id,
            userId: 'user-a',
            deletedAt,
            authSubjectKey: 'v1:integration-subject',
          }),
        );
        await retryDueArchiveJobs(
          retentionPrisma,
          new Date('2026-05-13T00:00:00.000Z'),
          targetHandlers.archiveHandlers(),
          { keyring: retainedVaultKeyring },
        );

        await expect(
          prisma.seasonParticipantProfileHistory.findFirstOrThrow({
            where: { participantId: 'participant-a' },
          }),
        ).resolves.toMatchObject({
          intro: '',
          introHiddenAt: null,
          redactionReason: 'ACCOUNT_DELETION',
        });
      });

      it('archived THREAD_RETENTION job은 메시지 본문을 retained body vault로 옮기고 tombstone 처리한다', async () => {
        await seedRegisteredAssignedParticipant(prisma, {
          userId: 'user-b',
          participantId: 'participant-b',
          email: 'user-b@kangwon.ac.kr',
          nickname: '유저나',
        });

        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'SYSTEM',
              note: 'thread retention 처리 테스트',
            },
          },
        });

        await prisma.conversationThread.create({
          data: {
            id: 'thread-a-b-retention',
            seasonId: 'season-integration',
            pairKey: 'participant-a:participant-b',
            participantAId: 'participant-a',
            participantBId: 'participant-b',
            openedByParticipantId: 'participant-a',
            threadKind: 'DIRECT',
            status: 'OPEN',
            messages: {
              create: [
                {
                  id: 'message-retention-1',
                  senderParticipantId: 'participant-a',
                  body: '원문 메시지 1',
                  sentAt: new Date('2026-05-01T01:00:00.000Z'),
                },
                {
                  id: 'message-retention-2',
                  senderParticipantId: 'participant-b',
                  body: '원문 메시지 2',
                  sentAt: new Date('2026-05-01T01:01:00.000Z'),
                },
              ],
            },
          },
        });

        await retentionPrisma.runSerializableTransaction((tx) =>
          createDeletionArchiveJobsTx(tx, {
            retainedIdentityId: retainedIdentity.id,
            userId: 'user-a',
            deletedAt,
            authSubjectKey: 'v1:integration-subject',
          }),
        );

        const waitingJob = await adminPrisma.archiveJob.findFirstOrThrow({
          where: {
            retainedIdentityId: retainedIdentity.id,
            target: 'THREAD_RETENTION',
            threadId: 'thread-a-b-retention',
          },
        });
        expect(waitingJob.status).toBe('WAITING_CONDITION');

        await prisma.conversationThread.update({
          where: { id: 'thread-a-b-retention' },
          data: {
            status: 'ARCHIVED',
            closedReason: 'SEASON_ENDED',
            closedAt: new Date('2026-05-20T00:00:00.000Z'),
          },
        });

        const activation = await activateThreadRetentionJobsForArchivedThreads(
          retentionPrisma,
          new Date('2026-05-20T00:00:00.000Z'),
        );
        expect(activation.activatedCount).toBeGreaterThanOrEqual(1);

        const sweep = await retryDueArchiveJobs(
          retentionPrisma,
          new Date('2026-05-20T00:00:00.000Z'),
          {
            ...targetHandlers.archiveHandlers(),
            ...createChatRetentionTargetHandlers({ bodySealKey: chatBodyKey.sealKey }).archive,
          },
          {
            keyring: retainedVaultKeyring,
          },
        );
        expect(sweep.succeededCount).toBeGreaterThanOrEqual(1);

        const succeededJob = await adminPrisma.archiveJob.findUniqueOrThrow({
          where: { id: waitingJob.id },
        });
        expect(succeededJob).toMatchObject({
          status: 'SUCCEEDED',
          manualReviewRequired: false,
          lastErrorCode: null,
        });

        const messages = await prisma.conversationMessage.findMany({
          where: { threadId: 'thread-a-b-retention' },
          orderBy: { id: 'asc' },
        });
        expect(messages).toHaveLength(2);
        expect(messages).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: 'message-retention-1',
              body: '보존 처리된 메시지입니다.',
              bodyState: 'TOMBSTONED',
              tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
              bodyVersion: 2,
            }),
            expect.objectContaining({
              id: 'message-retention-2',
              body: '보존 처리된 메시지입니다.',
              bodyState: 'TOMBSTONED',
              tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
              bodyVersion: 2,
            }),
          ]),
        );

        const tombstoneOutboxEvents = await prisma.$queryRaw<
          Array<{ id: string; eventType: string; payload: unknown }>
        >`
      SELECT "id", "eventType", "payload"
      FROM "ChatRealtimeOutboxEvent"
      WHERE "threadId" = ${'thread-a-b-retention'}
        AND "eventType" = ${'chat.message.tombstoned'}
      ORDER BY "occurredAt" ASC, "id" ASC
    `;
        expect(tombstoneOutboxEvents).toHaveLength(2);
        for (const event of tombstoneOutboxEvents) {
          const payloadText = JSON.stringify(event.payload);
          expect(payloadText).toContain('보존 처리된 메시지입니다.');
          expect(payloadText).not.toContain('원문 메시지 1');
          expect(payloadText).not.toContain('원문 메시지 2');
        }

        const tombstoneOutboxRecipients = await prisma.$queryRaw<
          Array<{ eventId: string; userId: string }>
        >`
      SELECT r."eventId", r."userId"
      FROM "ChatRealtimeEventRecipient" r
      INNER JOIN "ChatRealtimeOutboxEvent" e ON e."id" = r."eventId"
      WHERE e."threadId" = ${'thread-a-b-retention'}
        AND e."eventType" = ${'chat.message.tombstoned'}
      ORDER BY r."eventId" ASC, r."userId" ASC
    `;
        expect(tombstoneOutboxRecipients.map((row) => row.userId)).toEqual(
          expect.arrayContaining(['user-a', 'user-b']),
        );

        const [staleMessageCreatedCount] = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count
      FROM "ChatRealtimeOutboxEvent"
      WHERE "threadId" = ${'thread-a-b-retention'}
        AND "eventType" = ${'chat.message.created'}
        AND "aggregateId" IN (${'message-retention-1'}, ${'message-retention-2'})
    `;
        expect(staleMessageCreatedCount?.count).toBe(0);

        const retainedBodies = await adminPrisma.retainedVaultObject.findMany({
          where: { target: 'CHAT_MESSAGE_BODY', sourceTable: 'ConversationMessage' },
          orderBy: { sourceId: 'asc' },
          include: { holds: true },
        });
        expect(retainedBodies).toHaveLength(2);
        expect(retainedBodies[0]).toMatchObject({
          archiveJobId: waitingJob.id,
          target: 'CHAT_MESSAGE_BODY',
          sourceId: 'message-retention-1',
          subjectUserId: 'user-a',
          subjectRetainedIdentityId: retainedIdentity.id,
          subjectRole: 'MESSAGE_SENDER',
          keyPurpose: 'CHAT_BODY',
          keyVersion: 'chat-integration-v1',
        });
        expect(retainedBodies[0]?.encryptedPayload).toMatchObject({
          schemaVersion: 2,
          algorithm: 'x25519-hkdf-sha256-aes-256-gcm',
          keyVersion: 'chat-integration-v1',
        });
        expect(retainedBodies[0]?.payloadDigest).toHaveLength(64);
        expect(retainedBodies[0]?.holds[0]).toMatchObject({
          holdReason: 'CHAT_THREAD_ARCHIVE',
        });
        expect(retainedBodies[1]).toMatchObject({
          archiveJobId: waitingJob.id,
          target: 'CHAT_MESSAGE_BODY',
          sourceId: 'message-retention-2',
          subjectUserId: 'user-b',
          subjectRetainedIdentityId: null,
          subjectRole: 'MESSAGE_SENDER',
          keyPurpose: 'CHAT_BODY',
          keyVersion: 'chat-integration-v1',
        });
        expect(retainedBodies[1]?.encryptedPayload).toMatchObject({
          schemaVersion: 2,
          algorithm: 'x25519-hkdf-sha256-aes-256-gcm',
          keyVersion: 'chat-integration-v1',
        });
        expect(retainedBodies[1]?.payloadDigest).toHaveLength(64);
        expect(retainedBodies[1]?.holds[0]).toMatchObject({
          holdReason: 'CHAT_THREAD_ARCHIVE',
          holdUntil: null,
        });

        const disposalNow = new Date('2026-05-18T00:00:00.000Z');
        const disposal = await runCoreDisposal('retained-identity-anchor', disposalNow);
        expect(disposal.disposedCount).toBeGreaterThanOrEqual(1);
        await expect(
          adminPrisma.retainedIdentity.findUnique({ where: { id: retainedIdentity.id } }),
        ).resolves.toBeNull();
        // Chat bodies under an endless thread archive hold stay; the vault run removes only the due objects.
        await runCoreDisposal('retained-vault-object', disposalNow);

        const bodiesAfterIdentityDisposal = await adminPrisma.retainedVaultObject.findMany({
          where: { target: 'CHAT_MESSAGE_BODY', sourceTable: 'ConversationMessage' },
          orderBy: { sourceId: 'asc' },
        });
        expect(bodiesAfterIdentityDisposal).toHaveLength(2);
        expect(bodiesAfterIdentityDisposal).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              sourceId: 'message-retention-1',
              subjectRetainedIdentityId: null,
              state: 'RETAINED',
              keyPurpose: 'CHAT_BODY',
            }),
            expect.objectContaining({
              sourceId: 'message-retention-2',
              subjectRetainedIdentityId: null,
              state: 'RETAINED',
              keyPurpose: 'CHAT_BODY',
            }),
          ]),
        );
        expect(bodiesAfterIdentityDisposal.every((body) => body.encryptedPayload !== null)).toBe(
          true,
        );
        expect(bodiesAfterIdentityDisposal.every((body) => body.payloadDigest?.length === 64)).toBe(
          true,
        );
      });

      it('anchor가 지워진 뒤 성공한 탈퇴 archive job은 성공한 순간이 기한이라 다음 실행이 지우고 끝나지 않은 job은 남는다', async () => {
        await seedRegisteredAssignedParticipant(prisma, {
          userId: 'user-b',
          participantId: 'participant-b',
          email: 'user-b@kangwon.ac.kr',
          nickname: '유저나',
        });

        const deletedAt = new Date('2026-05-12T00:00:00.000Z');
        const owner = createRetainedIdentityOwner(retentionPrisma, accountIdentifiers, {
          identifierSealKey,
        });
        const retainedIdentity = await owner.createRetainedIdentitySnapshot({
          userId: 'user-a',
          deletedAt,
          metadata: {
            schemaVersion: 1,
            request: {
              requestedBy: 'SYSTEM',
              note: 'anchor 파기 뒤 늦게 성공한 job 테스트',
            },
          },
        });

        await prisma.conversationThread.create({
          data: {
            id: 'thread-a-b-detached',
            seasonId: 'season-integration',
            pairKey: 'participant-a:participant-b',
            participantAId: 'participant-a',
            participantBId: 'participant-b',
            openedByParticipantId: 'participant-a',
            threadKind: 'DIRECT',
            status: 'OPEN',
            messages: {
              create: {
                id: 'message-detached-1',
                senderParticipantId: 'participant-a',
                body: 'anchor보다 오래 열린 대화 본문',
                sentAt: new Date('2026-05-01T01:00:00.000Z'),
              },
            },
          },
        });

        await retentionPrisma.runSerializableTransaction((tx) =>
          createDeletionArchiveJobsTx(tx, {
            retainedIdentityId: retainedIdentity.id,
            userId: 'user-a',
            deletedAt,
            authSubjectKey: 'v1:integration-subject',
          }),
        );
        const threadJob = await adminPrisma.archiveJob.findFirstOrThrow({
          where: {
            retainedIdentityId: retainedIdentity.id,
            target: 'THREAD_RETENTION',
            threadId: 'thread-a-b-detached',
          },
        });
        expect(threadJob.status).toBe('WAITING_CONDITION');
        // Before the anchor is due, the security record job stops for manual review and the other jobs succeed.
        const manualReviewJob = await adminPrisma.archiveJob.findFirstOrThrow({
          where: { retainedIdentityId: retainedIdentity.id, target: 'AUTH_SECURITY_RECORD' },
        });
        await adminPrisma.archiveJob.update({
          where: { id: manualReviewJob.id },
          data: { status: 'FAILED_MANUAL_REVIEW', manualReviewRequired: true },
        });
        await adminPrisma.archiveJob.updateMany({
          where: {
            retainedIdentityId: retainedIdentity.id,
            id: { notIn: [threadJob.id, manualReviewJob.id] },
          },
          data: { status: 'SUCCEEDED', lastSucceededAt: new Date('2026-05-13T00:00:00.000Z') },
        });

        await expect(
          runCoreDisposal('retained-identity-anchor', new Date('2026-05-16T23:00:00.000Z')),
        ).resolves.toMatchObject({ disposedCount: 1 });
        const detachedJobs = await adminPrisma.archiveJob.findMany({
          where: { userId: 'user-a' },
          select: { id: true, status: true, retainedIdentityId: true },
        });
        expect(detachedJobs).toHaveLength(2);
        expect(detachedJobs).toEqual(
          expect.arrayContaining([
            { id: threadJob.id, status: 'WAITING_CONDITION', retainedIdentityId: null },
            { id: manualReviewJob.id, status: 'FAILED_MANUAL_REVIEW', retainedIdentityId: null },
          ]),
        );

        // Nothing has succeeded since the anchor went: the unfinished jobs stay.
        await expect(
          runCoreDisposal('detached-archive-job', new Date('2026-05-17T00:00:00.000Z')),
        ).resolves.toMatchObject({ disposedCount: 0, oldestDueAt: null, stoppedBy: 'drained' });
        await expect(
          adminPrisma.archiveJob.count({
            where: { id: { in: [threadJob.id, manualReviewJob.id] } },
          }),
        ).resolves.toBe(2);

        const archivedAt = new Date('2026-05-20T00:00:00.000Z');
        await prisma.conversationThread.update({
          where: { id: 'thread-a-b-detached' },
          data: { status: 'ARCHIVED', closedReason: 'SEASON_ENDED', closedAt: archivedAt },
        });
        await activateThreadRetentionJobsForArchivedThreads(retentionPrisma, archivedAt);
        await retryDueArchiveJobs(
          retentionPrisma,
          archivedAt,
          {
            ...targetHandlers.archiveHandlers(),
            ...createChatRetentionTargetHandlers({ bodySealKey: chatBodyKey.sealKey }).archive,
          },
          { keyring: retainedVaultKeyring },
        );
        await expect(
          adminPrisma.archiveJob.findUniqueOrThrow({
            where: { id: threadJob.id },
            select: { status: true, retainedIdentityId: true, lastSucceededAt: true },
          }),
        ).resolves.toEqual({
          status: 'SUCCEEDED',
          retainedIdentityId: null,
          lastSucceededAt: archivedAt,
        });

        await expect(runCoreDisposal('detached-archive-job', archivedAt)).resolves.toMatchObject({
          disposedCount: 1,
          batchCount: 1,
          oldestDueAt: null,
          stoppedBy: 'drained',
        });
        await expect(
          adminPrisma.archiveJob.findUnique({ where: { id: threadJob.id } }),
        ).resolves.toBeNull();
        // 2026-05-20T00:00Z is 2026-05-20 09:00 in KST.
        await expect(disposalRecord('detached-archive-job', '2026-05-20')).resolves.toEqual({
          deletedCount: 1,
          batchCount: 1,
          oldestBasisAt: archivedAt,
        });
        // The retained body keeps its own hold; only its link to the deleted job is cleared.
        await expect(
          adminPrisma.retainedVaultObject.findMany({
            where: { target: 'CHAT_MESSAGE_BODY', sourceId: 'message-detached-1' },
            select: { archiveJobId: true, state: true },
          }),
        ).resolves.toEqual([{ archiveJobId: null, state: 'RETAINED' }]);
        // The job stopped for manual review stays for the alarm, and a second run deletes nothing.
        await expect(runCoreDisposal('detached-archive-job', archivedAt)).resolves.toMatchObject({
          disposedCount: 0,
        });
        await expect(
          adminPrisma.archiveJob.findUniqueOrThrow({
            where: { id: manualReviewJob.id },
            select: { status: true, retainedIdentityId: true },
          }),
        ).resolves.toEqual({ status: 'FAILED_MANUAL_REVIEW', retainedIdentityId: null });
      });
    }
  });
}
