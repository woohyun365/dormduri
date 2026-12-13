import { describe, expect, it, vi } from 'vitest';
import { RetentionTargetHandlerRegistry } from '../composition/retention-target-handler.registry.js';
import type { RetentionDisposalTask } from '../disposal/retention-disposal-task.js';
import { RetentionSweepService } from './retention-sweep.service.js';

vi.mock('@repo/database/sql', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  setTransactionStatementTimeout: (timeoutMilliseconds: string) => ({ timeoutMilliseconds }),
}));

function makeObservability() {
  return { emitSweep: vi.fn().mockResolvedValue(undefined), recordDisposalTaskRun: vi.fn() };
}

// The batch transaction hands the task a client that only has to accept the statement timeout here.
function makeTransactionalWorker() {
  const tx = { $queryRawTyped: vi.fn().mockResolvedValue([]) };
  return {
    $transaction: vi.fn(<T>(work: (client: typeof tx) => Promise<T>) => work(tx)),
  };
}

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
      makeObservability() as never,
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

  it('파기 작업을 돌리고 지운 행 수와 남은 기한의 밀린 초를 작업 이름으로 기록한다', async () => {
    const observability = makeObservability();
    const service = new RetentionSweepService(
      makeTransactionalWorker() as never,
      new RetentionTargetHandlerRegistry(),
      observability as never,
    );
    const task: RetentionDisposalTask = {
      name: 'auth-verification-code',
      disposeBatch: vi.fn().mockResolvedValue(3),
      findOldestDueAt: vi.fn().mockResolvedValue(new Date('2026-05-31T23:58:00.000Z')),
    };

    await expect(
      service.runDisposalTask(task, now, Number.POSITIVE_INFINITY),
    ).resolves.toMatchObject({ disposedCount: 3, batchCount: 1, stoppedBy: 'drained' });

    expect(observability.recordDisposalTaskRun).toHaveBeenCalledExactlyOnceWith(
      'auth-verification-code',
      { disposedCount: 3, overdueSeconds: 120 },
    );
  });

  it('꺼진 파기 작업은 지우지 않고 밀린 초만 기록한다', async () => {
    const observability = makeObservability();
    const service = new RetentionSweepService(
      makeTransactionalWorker() as never,
      new RetentionTargetHandlerRegistry(),
      observability as never,
    );
    const disposeBatch = vi.fn();
    const task: RetentionDisposalTask = {
      name: 'auth-login-attempt',
      disposeBatch,
      findOldestDueAt: vi.fn().mockResolvedValue(new Date('2026-05-31T00:00:00.000Z')),
    };

    await service.observeDisposalTask(task, now);

    expect(disposeBatch).not.toHaveBeenCalled();
    expect(observability.recordDisposalTaskRun).toHaveBeenCalledExactlyOnceWith(
      'auth-login-attempt',
      { disposedCount: 0, overdueSeconds: 86_400 },
    );
  });

  it('sweep 끝 snapshot은 retention_worker 연결로 archive job backlog를 낸다', async () => {
    const observability = makeObservability();
    const retentionWorkerPrisma = makeRetentionWorkerPrisma();
    const service = new RetentionSweepService(
      retentionWorkerPrisma as never,
      new RetentionTargetHandlerRegistry(),
      observability as never,
    );

    await service.emitSweepSnapshot(now, 250);

    expect(observability.emitSweep).toHaveBeenCalledExactlyOnceWith({
      prisma: retentionWorkerPrisma,
      now,
      durationMs: 250,
    });
  });
});
