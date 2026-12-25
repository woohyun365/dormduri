import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RETENTION_SWEEP_INTERVAL_MS,
  RETENTION_SWEEP_RUN_TIME_LIMIT_MS,
  RetentionSweepScheduler,
} from './retention-sweep.scheduler.js';
import type { SweepTask } from './sweep-task-runner.js';

const DATABASE_NOW = new Date('2026-06-01T00:00:00.000Z');

function createFixture(
  options: {
    sweepEnabled?: boolean;
    disabledTasks?: string[];
    tasks?: SweepTask[];
  } = {},
) {
  const calls: string[] = [];
  const tasks: SweepTask[] = options.tasks ?? [
    {
      name: 'archive-job-retry',
      run: () => {
        calls.push('archive-job-retry');
        return Promise.resolve({ processedCount: 0 });
      },
    },
    {
      name: 'auth-security-event',
      run: () => {
        calls.push('auth-security-event');
        return Promise.resolve({ disposedCount: 1 });
      },
    },
  ];
  const prisma = { getDatabaseNow: vi.fn().mockResolvedValue(DATABASE_NOW) };
  const retentionSweep = { emitSweepSnapshot: vi.fn().mockResolvedValue(undefined) };
  const intervals = new Map<string, ReturnType<typeof setInterval>>();
  const registry = {
    doesExist: (kind: string, name: string) => kind === 'interval' && intervals.has(name),
    addInterval: vi.fn((name: string, interval: ReturnType<typeof setInterval>) =>
      intervals.set(name, interval),
    ),
    deleteInterval: vi.fn((name: string) => {
      clearInterval(intervals.get(name));
      intervals.delete(name);
    }),
  };
  const backgroundJobMetrics = {
    recordSucceeded: vi.fn(),
    recordFailed: vi.fn(),
    recordTaskSucceeded: vi.fn(),
    recordTaskFailed: vi.fn(),
  };
  const acquiredListeners: (() => void)[] = [];
  const jobLock = {
    held: true,
    canStart: () => jobLock.held,
    track: vi.fn(),
    join: (onAcquired: () => void) => void acquiredListeners.push(onAcquired),
    acquire: () => {
      jobLock.held = true;
      for (const listener of acquiredListeners) listener();
    },
  };
  const scheduler = new RetentionSweepScheduler(
    prisma as never,
    tasks as never,
    retentionSweep as never,
    registry as never,
    {
      sweepEnabled: options.sweepEnabled ?? true,
      sweepIntervalMs: 60_000,
      disabledTasks: new Set(options.disabledTasks ?? []),
    },
    jobLock as never,
    backgroundJobMetrics as never,
  );
  return {
    scheduler,
    calls,
    prisma,
    retentionSweep,
    intervals,
    registry,
    backgroundJobMetrics,
    jobLock,
  };
}

describe('RetentionSweepScheduler', () => {
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-06-01T00:00:00.000Z') });
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sweep이 꺼져 있으면 interval도 실행도 만들지 않는다', async () => {
    const f = createFixture({ sweepEnabled: false });

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(RETENTION_SWEEP_INTERVAL_MS);

    expect(f.registry.addInterval).not.toHaveBeenCalled();
    expect(f.calls).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('시작 때 15분 interval을 등록하고 기다리지 않고 한 번 돌린 뒤, 15분마다 다시 돈다', async () => {
    const f = createFixture();

    f.scheduler.onApplicationBootstrap();
    expect(f.registry.addInterval).toHaveBeenCalledExactlyOnceWith(
      'retention-periodic-sweep',
      expect.anything(),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls).toEqual(['archive-job-retry', 'auth-security-event']);

    await vi.advanceTimersByTimeAsync(RETENTION_SWEEP_INTERVAL_MS - 1);
    expect(f.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.calls).toHaveLength(4);
  });

  it('예약 실행은 작업별 성공과 sweep 성공을 기록하고 끝에 archive job snapshot을 낸다', async () => {
    const f = createFixture();

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(f.backgroundJobMetrics.recordTaskSucceeded.mock.calls).toEqual([
      ['retention_sweep', 'archive-job-retry'],
      ['retention_sweep', 'auth-security-event'],
    ]);
    expect(f.backgroundJobMetrics.recordSucceeded).toHaveBeenCalledExactlyOnceWith(
      'retention_sweep',
    );
    expect(f.retentionSweep.emitSweepSnapshot).toHaveBeenCalledExactlyOnceWith(
      DATABASE_NOW,
      expect.any(Number),
    );
  });

  it('한 작업이 실패해도 다음 작업은 돌고 작업 실패와 sweep 실패를 기록한다', async () => {
    const calls: string[] = [];
    const f = createFixture({
      tasks: [
        { name: 'archive-job-retry', run: () => Promise.reject(new Error('archive down')) },
        {
          name: 'auth-security-event',
          run: () => {
            calls.push('auth-security-event');
            return Promise.resolve({});
          },
        },
      ],
    });

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(calls).toEqual(['auth-security-event']);
    expect(f.backgroundJobMetrics.recordTaskFailed).toHaveBeenCalledExactlyOnceWith(
      'retention_sweep',
      'archive-job-retry',
    );
    expect(f.backgroundJobMetrics.recordFailed).toHaveBeenCalledExactlyOnceWith('retention_sweep');
    expect(f.backgroundJobMetrics.recordSucceeded).not.toHaveBeenCalled();
  });

  it('snapshot 실패는 log만 남기고 끝난 작업의 성공을 깨지 않는다', async () => {
    const f = createFixture();
    f.retentionSweep.emitSweepSnapshot.mockRejectedValueOnce(new Error('gauge query down'));

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(errorLog).toHaveBeenCalledWith(
      'Retention sweep snapshot emission failed',
      expect.stringContaining('gauge query down'),
    );
    expect(f.backgroundJobMetrics.recordSucceeded).toHaveBeenCalledExactlyOnceWith(
      'retention_sweep',
    );
  });

  it('DB 시각을 못 읽으면 실행 전체를 실패로 기록하고 다음 interval에 다시 돈다', async () => {
    const f = createFixture();
    f.prisma.getDatabaseNow.mockRejectedValueOnce(new Error('database down'));

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(f.calls).toEqual([]);
    expect(errorLog).toHaveBeenCalledWith(
      'Retention sweep failed',
      expect.stringContaining('database down'),
    );
    expect(f.backgroundJobMetrics.recordFailed).toHaveBeenCalledExactlyOnceWith('retention_sweep');

    await vi.advanceTimersByTimeAsync(RETENTION_SWEEP_INTERVAL_MS);
    expect(f.calls).toEqual(['archive-job-retry', 'auth-security-event']);
  });

  it('실행이 120초를 넘기면 남은 작업은 다음 실행의 앞에서 돈다', async () => {
    const calls: string[] = [];
    const f = createFixture({
      tasks: [
        {
          name: 'archive-job-retry',
          run: () => {
            calls.push('archive-job-retry');
            vi.setSystemTime(Date.now() + RETENTION_SWEEP_RUN_TIME_LIMIT_MS + 1);
            return Promise.resolve({});
          },
        },
        {
          name: 'auth-security-event',
          run: () => {
            calls.push('auth-security-event');
            return Promise.resolve({});
          },
        },
      ],
    });

    const first = await f.scheduler.runSweep();
    expect(first.deferredTasks).toEqual(['auth-security-event']);
    expect(calls).toEqual(['archive-job-retry']);

    await f.scheduler.runSweep();
    expect(calls).toEqual(['archive-job-retry', 'auth-security-event', 'archive-job-retry']);
  });

  it('꺼진 작업은 돌리지 않고 결과에 꺼짐으로 남긴다', async () => {
    const f = createFixture({ disabledTasks: ['auth-security-event'] });

    const result = await f.scheduler.runSweep();

    expect(f.calls).toEqual(['archive-job-retry']);
    expect(result.disabledTasks).toEqual(['auth-security-event']);
  });

  it('수동 실행은 예약 실행 지표를 기록하지 않는다', async () => {
    const f = createFixture();

    await f.scheduler.runSweep(new Date('2026-06-02T00:00:00.000Z'));

    expect(f.prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(f.backgroundJobMetrics.recordSucceeded).not.toHaveBeenCalled();
    expect(f.backgroundJobMetrics.recordTaskSucceeded).not.toHaveBeenCalled();
  });

  it('실행 중에 온 interval은 겹쳐 돌지 않는다', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = vi.fn(async () => {
      await pending;
      return {};
    });
    const f = createFixture({ tasks: [{ name: 'archive-job-retry', run }] });

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(RETENTION_SWEEP_INTERVAL_MS);
    expect(run).toHaveBeenCalledOnce();

    release();
    await vi.advanceTimersByTimeAsync(RETENTION_SWEEP_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('종료 때 interval을 지우고 도는 실행이 끝날 때까지 기다린다', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const f = createFixture({
      tasks: [
        {
          name: 'archive-job-retry',
          run: async () => {
            await pending;
            return {};
          },
        },
      ],
    });
    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    const settled = vi.fn();

    const destroyed = f.scheduler.onModuleDestroy().then(settled);
    expect(f.registry.deleteInterval).toHaveBeenCalledWith('retention-periodic-sweep');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(settled).not.toHaveBeenCalled();

    release();
    await destroyed;
    expect(settled).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);

    f.scheduler.onApplicationBootstrap();
    expect(f.registry.addInterval).toHaveBeenCalledOnce();
  });

  it('잠금이 없으면 돌지 않고, 잠금을 쥐는 때 바로 한 번 돈다', async () => {
    const f = createFixture();
    f.jobLock.held = false;

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(RETENTION_SWEEP_INTERVAL_MS);
    expect(f.calls).toEqual([]);

    f.jobLock.acquire();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls).toEqual(['archive-job-retry', 'auth-security-event']);
  });

  it('도는 동안 잠금을 넘기거나 잃으면 지금 작업까지만 끝내고, 다시 쥐면 남은 작업부터 돈다', async () => {
    const calls: string[] = [];
    const f: ReturnType<typeof createFixture> = createFixture({
      tasks: [
        {
          name: 'archive-job-retry',
          run: () => {
            calls.push('archive-job-retry');
            f.jobLock.held = false;
            return Promise.resolve({});
          },
        },
        {
          name: 'auth-security-event',
          run: () => {
            calls.push('auth-security-event');
            return Promise.resolve({});
          },
        },
      ],
    });

    f.scheduler.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['archive-job-retry']);

    f.jobLock.acquire();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['archive-job-retry', 'auth-security-event', 'archive-job-retry']);
  });
});
