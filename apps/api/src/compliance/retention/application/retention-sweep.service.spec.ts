import { describe, expect, it, vi } from 'vitest';
import { RetentionTargetHandlerRegistry } from '../composition/retention-target-handler.registry.js';
import type { RetentionDisposalTask } from '../disposal/retention-disposal-task.js';
import { RetentionSweepService } from './retention-sweep.service.js';

vi.mock('@repo/database/sql', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  setTransactionStatementTimeout: (timeoutMilliseconds: string) => ({ timeoutMilliseconds }),
}));

function makeObservability() {
  return {
    emitSweep: vi.fn().mockResolvedValue(undefined),
    recordDisposalTaskRun: vi.fn(),
    recordClockNotStarted: vi.fn(),
  };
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
    $queryRawTyped: vi.fn().mockResolvedValue([]),
    archiveJob: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn(),
    },
    conversationThread: {
      findMany: vi.fn(),
    },
  };
}

describe('RetentionSweepService', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  it('archive job 처리를 RetentionWorkerPrismaService boundary로 위임하고 자기 파기 작업을 내놓는다', async () => {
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
    expect(retentionWorkerPrisma.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(retentionWorkerPrisma.archiveJob.findMany).toHaveBeenCalledTimes(1);
    expect(service.disposalTasks.map((task) => task.name)).toEqual([
      'retained-vault-object',
      'retained-identity-anchor',
      'detached-archive-job',
      'retention-case',
      'retention-access-log',
      'registration-block',
      'account-carryover',
      'data-disposal-record',
    ]);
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

  it('기준 시각이 없는 오래된 행을 세는 작업은 돌 때도 꺼져 있을 때도 그 수를 기록하고, 세지 않는 작업은 기록하지 않는다', async () => {
    const observability = makeObservability();
    const service = new RetentionSweepService(
      makeTransactionalWorker() as never,
      new RetentionTargetHandlerRegistry(),
      observability as never,
    );
    const task: RetentionDisposalTask = {
      name: 'support-ticket',
      disposeBatch: vi.fn().mockResolvedValue(0),
      findOldestDueAt: vi.fn().mockResolvedValue(null),
    };

    await service.runDisposalTask(task, now, Number.POSITIVE_INFINITY);
    await service.observeDisposalTask(task, now);
    expect(observability.recordClockNotStarted).not.toHaveBeenCalled();

    const counted = { ...task, countClockNotStarted: vi.fn().mockResolvedValue(0) };
    await service.runDisposalTask(counted, now, Number.POSITIVE_INFINITY);
    counted.countClockNotStarted.mockResolvedValue(3);
    await service.observeDisposalTask(counted, now);
    // Zero is recorded too: the gauge has to come down when the last such row is closed.
    expect(observability.recordClockNotStarted.mock.calls).toEqual([
      ['support-ticket', 0],
      ['support-ticket', 3],
    ]);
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
