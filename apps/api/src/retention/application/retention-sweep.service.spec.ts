import { describe, expect, it, vi } from 'vitest';
import { RetentionTargetHandlerRegistry } from '../composition/retention-target-handler.registry.js';
import { RetentionSweepService } from './retention-sweep.service.js';

function makeRetentionWorkerPrisma() {
  return {
    $queryRawTyped: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]),
    archiveJob: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn(),
    },
    conversationThread: {
      findMany: vi.fn(),
    },
    retainedIdentity: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn(),
    },
    retainedVaultObject: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn(),
    },
    retentionAccessLog: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
    retentionReviewJob: {
      update: vi.fn(),
    },
  };
}

describe('RetentionSweepService', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  it('retention owner functions를 RetentionWorkerPrismaService boundary로 위임한다', async () => {
    const retentionWorkerPrisma = makeRetentionWorkerPrisma();
    const service = new RetentionSweepService(
      retentionWorkerPrisma as never,
      new RetentionTargetHandlerRegistry(),
    );

    await expect(service.activateThreadRetentionJobsForArchivedThreads(now)).resolves.toEqual({
      activatedCount: 0,
    });
    await expect(service.retryDueDeletionArchiveJobs(now)).resolves.toEqual({
      processedCount: 0,
      succeededCount: 0,
      retryScheduledCount: 0,
      manualReviewCount: 0,
      waitingConditionCount: 0,
    });
    await expect(service.disposeExpiredRetainedIdentities(now)).resolves.toEqual({
      processedCount: 0,
    });
    await expect(service.retryDueRetentionReviewJobs(now)).resolves.toEqual({
      processedCount: 0,
      succeededCount: 0,
      retryScheduledCount: 0,
      manualReviewCount: 0,
      reviewedCount: 0,
      minimizedCount: 0,
    });
    await expect(service.disposeDueRetentionAccessLogs(now)).resolves.toEqual({
      processedCount: 0,
      nextDueAt: null,
    });

    type RetainedIdentityFindManyArgs = { take: number; where: { retentionDisposedAt: null } };
    type RetainedVaultObjectFindManyArgs = { take: number; where: { state: string } };

    expect(retentionWorkerPrisma.$queryRawTyped).toHaveBeenCalledTimes(3);
    expect(retentionWorkerPrisma.archiveJob.findMany).toHaveBeenCalledTimes(1);
    const [[retainedIdentityFindManyArgs]] = retentionWorkerPrisma.retainedIdentity.findMany.mock
      .calls as [[RetainedIdentityFindManyArgs]];
    expect(retainedIdentityFindManyArgs.where.retentionDisposedAt).toBeNull();
    expect(retainedIdentityFindManyArgs.take).toBe(100);

    const [[retainedVaultObjectFindManyArgs]] = retentionWorkerPrisma.retainedVaultObject.findMany
      .mock.calls as [[RetainedVaultObjectFindManyArgs]];
    expect(retainedVaultObjectFindManyArgs.where.state).toBe('RETAINED');
    expect(retainedVaultObjectFindManyArgs.take).toBe(100);
  });
});
