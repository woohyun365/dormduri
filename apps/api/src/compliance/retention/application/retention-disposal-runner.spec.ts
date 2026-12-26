import { describe, expect, it, vi } from 'vitest';
import type { RetentionDisposalTask } from '../disposal/retention-disposal-task.js';
import {
  RETENTION_DISPOSAL_BATCH_LIMIT,
  countRetentionClockNotStarted,
  findRetentionDisposalOldestDueAt,
  runRetentionDisposalTask,
} from './retention-disposal-runner.js';

vi.mock('@repo/database/sql', () => ({
  setTransactionStatementTimeout: (timeoutMilliseconds: string) => ({
    statement: 'setTransactionStatementTimeout',
    timeoutMilliseconds,
  }),
}));

const now = new Date('2026-06-01T00:00:00.000Z');

function makeWorker() {
  const events: string[] = [];
  const tx = {
    $queryRawTyped: vi.fn((query: { timeoutMilliseconds: string }) => {
      events.push(`statement-timeout:${query.timeoutMilliseconds}`);
      return Promise.resolve([{ statementTimeout: query.timeoutMilliseconds }]);
    }),
  };
  const worker = {
    $transaction: vi.fn(
      async <T>(work: (client: typeof tx) => Promise<T>, options?: { timeout?: number }) => {
        events.push(`transaction:${options?.timeout}`);
        return work(tx);
      },
    ),
  };
  return { worker, tx, events };
}

function makeTask(batches: number[], oldestDueAt: Date | null, onBatch?: () => void) {
  const remaining = [...batches];
  const disposeBatch = vi.fn(() => {
    onBatch?.();
    return Promise.resolve(remaining.shift() ?? 0);
  });
  const findOldestDueAt = vi.fn().mockResolvedValue(oldestDueAt);
  const task: RetentionDisposalTask = {
    name: 'auth-security-event',
    disposeBatch,
    findOldestDueAt,
  };
  return { task, disposeBatch, findOldestDueAt };
}

describe('runRetentionDisposalTask', () => {
  it('가득 찬 batch가 이어지는 동안 반복하고, 덜 찬 batch에서 멈춘 뒤 남은 기한을 읽는다', async () => {
    const { worker, events } = makeWorker();
    const dueAt = new Date('2026-05-31T00:00:00.000Z');
    const { task, disposeBatch, findOldestDueAt } = makeTask([500, 500, 12], dueAt);

    const run = await runRetentionDisposalTask(worker as never, task, {
      now,
      runDeadlineMs: Number.POSITIVE_INFINITY,
      clock: () => 0,
    });

    expect(run).toEqual({
      disposedCount: 1012,
      batchCount: 3,
      oldestDueAt: dueAt.toISOString(),
      stoppedBy: 'drained',
    });
    expect(disposeBatch).toHaveBeenCalledTimes(3);
    expect(disposeBatch).toHaveBeenCalledWith(
      expect.objectContaining({ now, limit: RETENTION_DISPOSAL_BATCH_LIMIT }),
    );
    expect(findOldestDueAt).toHaveBeenCalledOnce();
    // Every batch and the deadline query run in their own transaction that first sets a 10 s statement timeout.
    expect(events).toEqual([
      'transaction:15000',
      'statement-timeout:10000',
      'transaction:15000',
      'statement-timeout:10000',
      'transaction:15000',
      'statement-timeout:10000',
      'transaction:15000',
      'statement-timeout:10000',
    ]);
  });

  it('작업 시간 상한 10초가 지나면 다음 batch를 시작하지 않는다', async () => {
    const { worker } = makeWorker();
    let clock = 0;
    const { task, findOldestDueAt } = makeTask([500, 500, 500, 500], null, () => {
      clock += 4_000;
    });

    const run = await runRetentionDisposalTask(worker as never, task, {
      now,
      runDeadlineMs: Number.POSITIVE_INFINITY,
      clock: () => clock,
    });

    expect(run).toMatchObject({ disposedCount: 1500, batchCount: 3, stoppedBy: 'time-limit' });
    expect(findOldestDueAt).toHaveBeenCalledOnce();
  });

  it('실행 전체 마감이 작업 상한보다 이르면 그 마감에서 멈춘다', async () => {
    const { worker } = makeWorker();
    let clock = 0;
    const { task } = makeTask([500, 500], null, () => {
      clock += 4_000;
    });

    const run = await runRetentionDisposalTask(worker as never, task, {
      now,
      runDeadlineMs: 3_000,
      clock: () => clock,
    });

    expect(run).toMatchObject({ disposedCount: 500, batchCount: 1, stoppedBy: 'time-limit' });
  });

  it('마감이 이미 지났으면 지우지 않고 남은 기한만 읽는다', async () => {
    const { worker } = makeWorker();
    const dueAt = new Date('2026-05-01T00:00:00.000Z');
    const { task, disposeBatch } = makeTask([500], dueAt);

    const run = await runRetentionDisposalTask(worker as never, task, {
      now,
      runDeadlineMs: 0,
      clock: () => 0,
    });

    expect(run).toEqual({
      disposedCount: 0,
      batchCount: 0,
      oldestDueAt: dueAt.toISOString(),
      stoppedBy: 'time-limit',
    });
    expect(disposeBatch).not.toHaveBeenCalled();
  });

  it('batch 실패는 sweep 작업 격리가 받도록 그대로 던진다', async () => {
    const { worker } = makeWorker();
    const { task, disposeBatch, findOldestDueAt } = makeTask([], null);
    const error = new Error('canceling statement due to statement timeout');
    disposeBatch.mockRejectedValueOnce(error);

    await expect(
      runRetentionDisposalTask(worker as never, task, {
        now,
        runDeadlineMs: Number.POSITIVE_INFINITY,
        clock: () => 0,
      }),
    ).rejects.toBe(error);
    expect(findOldestDueAt).not.toHaveBeenCalled();
  });
});

describe('countRetentionClockNotStarted', () => {
  it('세는 작업이면 statement timeout을 건 transaction에서 세고, 세지 않는 작업이면 연결을 쓰지 않는다', async () => {
    const { worker, events } = makeWorker();
    const { task } = makeTask([], null);
    const countClockNotStarted = vi.fn().mockResolvedValue(2);

    await expect(
      countRetentionClockNotStarted(worker as never, { ...task, countClockNotStarted }, now),
    ).resolves.toBe(2);
    expect(countClockNotStarted).toHaveBeenCalledWith(expect.objectContaining({ now }));
    expect(events).toEqual(['transaction:15000', 'statement-timeout:10000']);

    await expect(countRetentionClockNotStarted(worker as never, task, now)).resolves.toBeNull();
    expect(worker.$transaction).toHaveBeenCalledOnce();
  });
});

describe('findRetentionDisposalOldestDueAt', () => {
  it('기한 query도 statement timeout을 건 transaction에서 읽는다', async () => {
    const { worker, events } = makeWorker();
    const dueAt = new Date('2026-05-31T00:00:00.000Z');
    const { task, disposeBatch, findOldestDueAt } = makeTask([], dueAt);

    await expect(findRetentionDisposalOldestDueAt(worker as never, task, now)).resolves.toBe(dueAt);

    expect(findOldestDueAt).toHaveBeenCalledWith(expect.objectContaining({ now }));
    expect(disposeBatch).not.toHaveBeenCalled();
    expect(events).toEqual(['transaction:15000', 'statement-timeout:10000']);
  });
});
