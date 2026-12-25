import { describe, expect, it, vi } from 'vitest';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import type { RetentionRequestTask } from '#compliance/retention/requests/retention-request-task.js';
import { buildRetentionSweepTasks } from './retention-sweep-tasks.adapter.js';

describe('buildRetentionSweepTasks', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  function disposalTask(name: RetentionDisposalTask['name']): RetentionDisposalTask {
    return { name, disposeBatch: vi.fn(), findOldestDueAt: vi.fn() };
  }

  const coreTask = disposalTask('retained-identity-anchor');
  const ownerTask = disposalTask('auth-security-event');
  const requestTask: RetentionRequestTask = {
    name: 'safety-retention-request',
    listWaiting: vi.fn(),
    handle: vi.fn(),
  };

  function makePort() {
    return {
      disposalTasks: [coreTask],
      activateThreadRetentionJobsForArchivedThreads: vi
        .fn()
        .mockResolvedValue({ activatedCount: 1 }),
      retryDueDeletionArchiveJobs: vi.fn().mockResolvedValue({ processedCount: 2 }),
      runRequestTask: vi.fn().mockResolvedValue({ handledCount: 3 }),
      runDisposalTask: vi.fn().mockResolvedValue({ disposedCount: 6 }),
      observeDisposalTask: vi.fn().mockResolvedValue(undefined),
      emitSweepSnapshot: vi.fn(),
    };
  }

  it('archive job 단계를 먼저, 남은 보존 요청, retention core 파기 작업, 넘겨받은 파기 작업 순서로 둔다', () => {
    const tasks = buildRetentionSweepTasks(makePort(), [requestTask], [ownerTask]);

    expect(tasks.map((task) => task.name)).toEqual([
      'thread-retention-activation',
      'archive-job-retry',
      'safety-retention-request',
      'retained-identity-anchor',
      'auth-security-event',
    ]);
  });

  it('archive job 단계는 retention sweep port의 같은 이름 호출로 이어진다', async () => {
    const port = makePort();
    const steps = buildRetentionSweepTasks(port, [requestTask], []).slice(0, 2);

    await expect(Promise.all(steps.map((task) => task.run(now, 0)))).resolves.toEqual([
      { activatedCount: 1 },
      { processedCount: 2 },
    ]);
    expect(port.activateThreadRetentionJobsForArchivedThreads).toHaveBeenCalledWith(now);
    expect(port.retryDueDeletionArchiveJobs).toHaveBeenCalledWith(now);
    expect(steps.every((task) => task.observeDisabled === undefined)).toBe(true);
  });

  it('보존 요청은 실행 마감과 함께 port로 돌고, 꺼지면 아무것도 관측하지 않는다', async () => {
    const port = makePort();
    const step = buildRetentionSweepTasks(port, [requestTask], []).find(
      (task) => task.name === 'safety-retention-request',
    );

    await expect(step?.run(now, 120_000)).resolves.toEqual({ handledCount: 3 });
    expect(port.runRequestTask).toHaveBeenCalledExactlyOnceWith(requestTask, now, 120_000);
    expect(step).not.toHaveProperty('observeDisabled');
  });

  it('파기 작업은 실행 마감과 함께 port로 돌고, 꺼지면 port로 밀린 기한만 관측한다', async () => {
    const port = makePort();
    const [core, owner] = buildRetentionSweepTasks(port, [requestTask], [ownerTask]).slice(-2);

    await expect(core?.run(now, 120_000)).resolves.toEqual({ disposedCount: 6 });
    await expect(owner?.run(now, 120_000)).resolves.toEqual({ disposedCount: 6 });
    await owner?.observeDisabled?.(now);

    expect(port.runDisposalTask).toHaveBeenNthCalledWith(1, coreTask, now, 120_000);
    expect(port.runDisposalTask).toHaveBeenNthCalledWith(2, ownerTask, now, 120_000);
    expect(port.observeDisposalTask).toHaveBeenCalledExactlyOnceWith(ownerTask, now);
  });
});
