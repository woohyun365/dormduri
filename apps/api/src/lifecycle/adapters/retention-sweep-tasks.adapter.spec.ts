import { describe, expect, it, vi } from 'vitest';
import type { RetentionDisposalTask } from '../../retention/disposal/retention-disposal-task.js';
import { buildRetentionSweepTasks } from './retention-sweep-tasks.adapter.js';

describe('buildRetentionSweepTasks', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  function makePort() {
    return {
      activateThreadRetentionJobsForArchivedThreads: vi
        .fn()
        .mockResolvedValue({ activatedCount: 1 }),
      retryDueDeletionArchiveJobs: vi.fn().mockResolvedValue({ processedCount: 2 }),
      disposeExpiredRetainedIdentities: vi.fn().mockResolvedValue({ processedCount: 3 }),
      retryDueRetentionReviewJobs: vi.fn().mockResolvedValue({ processedCount: 4 }),
      disposeDueRetentionAccessLogs: vi
        .fn()
        .mockResolvedValue({ processedCount: 5, nextDueAt: null }),
      runDisposalTask: vi.fn().mockResolvedValue({ disposedCount: 6 }),
      observeDisposalTask: vi.fn().mockResolvedValue(undefined),
      emitSweepSnapshot: vi.fn(),
    };
  }

  const disposalTask: RetentionDisposalTask = {
    name: 'auth-security-event',
    disposeBatch: vi.fn(),
    findOldestDueAt: vi.fn(),
  };

  it('archive job 단계를 먼저, 넘겨받은 파기 작업을 그 뒤에 둔다', () => {
    const tasks = buildRetentionSweepTasks(makePort(), [disposalTask]);

    expect(tasks.map((task) => task.name)).toEqual([
      'thread-retention-activation',
      'archive-job-retry',
      'retained-identity-disposal',
      'retention-review-job-retry',
      'retention-access-log-disposal',
      'auth-security-event',
    ]);
  });

  it('각 단계는 retention sweep port의 같은 이름 호출로 이어진다', async () => {
    const port = makePort();
    const tasks = buildRetentionSweepTasks(port, []);

    await expect(Promise.all(tasks.map((task) => task.run(now, 0)))).resolves.toEqual([
      { activatedCount: 1 },
      { processedCount: 2 },
      { processedCount: 3 },
      { processedCount: 4 },
      { processedCount: 5, nextDueAt: null },
    ]);
    expect(port.activateThreadRetentionJobsForArchivedThreads).toHaveBeenCalledWith(now);
    expect(port.retryDueDeletionArchiveJobs).toHaveBeenCalledWith(now);
    expect(port.disposeExpiredRetainedIdentities).toHaveBeenCalledWith(now);
    expect(port.retryDueRetentionReviewJobs).toHaveBeenCalledWith(now);
    expect(port.disposeDueRetentionAccessLogs).toHaveBeenCalledWith(now);
    expect(tasks.every((task) => task.observeDisabled === undefined)).toBe(true);
  });

  it('파기 작업은 실행 마감과 함께 port로 돌고, 꺼지면 port로 밀린 기한만 관측한다', async () => {
    const port = makePort();
    const [task] = buildRetentionSweepTasks(port, [disposalTask]).slice(-1);

    await expect(task?.run(now, 120_000)).resolves.toEqual({ disposedCount: 6 });
    await task?.observeDisabled?.(now);

    expect(port.runDisposalTask).toHaveBeenCalledExactlyOnceWith(disposalTask, now, 120_000);
    expect(port.observeDisposalTask).toHaveBeenCalledExactlyOnceWith(disposalTask, now);
  });
});
