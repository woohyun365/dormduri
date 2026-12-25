import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
const mockCronJobs = vi.hoisted(
  (): Array<{
    runAt: Date;
    onTick: () => Promise<void>;
    start: Mock;
  }> => [],
);

vi.mock('cron', () => ({
  CronJob: vi.fn(function CronJob(runAt: Date, onTick: () => Promise<void>) {
    const job = { runAt, onTick, start: vi.fn() };
    mockCronJobs.push(job);
    return job;
  }),
}));

import { BOUNDARY_JOB_PREFIX } from './lifecycle-boundary-schedule.port.js';
import { LifecycleSweepService } from './lifecycle-sweep.service.js';
import type { LifecycleSweepTaskPort } from './lifecycle-sweep-task.port.js';
import { Logger } from '@nestjs/common';

function createJobLock() {
  const listeners: (() => void)[] = [];
  const lock = {
    held: true,
    canStart: () => lock.held,
    track: vi.fn(),
    join: (onAcquired: () => void) => void listeners.push(onAcquired),
    acquire: () => {
      lock.held = true;
      for (const listener of listeners) listener();
    },
  };
  return lock;
}

function createScheduledFixture(sweepEnabled = true) {
  const prisma = { getDatabaseNow: vi.fn().mockResolvedValue(new Date('2026-06-01T00:00:00Z')) };
  const run = vi.fn<LifecycleSweepTaskPort<'participantBackfill'>['run']>().mockResolvedValue([]);
  const boundarySchedule = {
    buildBoundaryJobs: vi
      .fn()
      .mockResolvedValue([
        { name: `${BOUNDARY_JOB_PREFIX}:season-1:matching-start`, runAt: new Date('2099-01-01') },
      ]),
  };
  const cronJobs = new Map<string, (typeof mockCronJobs)[number]>();
  const intervals = new Map<string, ReturnType<typeof setInterval>>();
  const registry = {
    getCronJobs: () => cronJobs,
    doesExist: (kind: string, name: string) =>
      kind === 'interval' ? intervals.has(name) : cronJobs.has(name),
    addCronJob: (name: string, job: (typeof mockCronJobs)[number]) => cronJobs.set(name, job),
    deleteCronJob: (name: string) => cronJobs.delete(name),
    addInterval: (name: string, interval: ReturnType<typeof setInterval>) =>
      intervals.set(name, interval),
    deleteInterval: (name: string) => {
      clearInterval(intervals.get(name));
      intervals.delete(name);
    },
  };
  const backgroundJobMetrics = {
    recordSucceeded: vi.fn(),
    recordFailed: vi.fn(),
    recordTaskSucceeded: vi.fn(),
    recordTaskFailed: vi.fn(),
  };
  const jobLock = createJobLock();
  const service = new LifecycleSweepService(
    prisma as never,
    [{ name: 'participantBackfill', order: 1, run }],
    boundarySchedule,
    registry as never,
    { sweepEnabled, sweepIntervalMs: 1_000, disabledTasks: new Set<string>() },
    jobLock as never,
    backgroundJobMetrics as never,
  );
  function boundaryTick() {
    const job = cronJobs.values().next().value;
    if (!job) throw new Error('registered boundary job required');
    return job.onTick();
  }
  return {
    service,
    prisma,
    run,
    boundarySchedule,
    cronJobs,
    intervals,
    backgroundJobMetrics,
    boundaryTick,
    registry,
    jobLock,
  };
}

describe('LifecycleSweepService', () => {
  beforeEach(() => {
    mockCronJobs.length = 0;
    vi.clearAllMocks();
  });

  it.each(
    (['refresh', 'bootstrap', 'periodic'] as const).flatMap((entry) =>
      (['clock', 'schedule'] as const).flatMap((point) =>
        (['resolve', 'reject'] as const).map((outcome) => ({ entry, point, outcome })),
      ),
    ),
  )(
    '$entry / pending $point / $outcome: destroy 이후 timer를 생성하지 않는다',
    async ({ entry, point, outcome }) => {
      vi.useFakeTimers();
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const f = createScheduledFixture();
      const externalInterval = setInterval(() => undefined, 60_000);
      const externalCron = {
        runAt: new Date('2099-01-01'),
        onTick: () => Promise.resolve(),
        start: vi.fn(),
      };
      f.intervals.set('external-interval', externalInterval);
      f.cronJobs.set('external-cron', externalCron);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const error = new Error('pending lookup rejected');
      let settled: Promise<unknown> | undefined;
      try {
        if (entry === 'periodic') await f.service.onApplicationBootstrap();
        const constructed = mockCronJobs.length;
        const addCron = vi.spyOn(f.registry, 'addCronJob');
        const addInterval = vi.spyOn(f.registry, 'addInterval');
        const delayed = async () => {
          await pending;
          if (outcome === 'reject') throw error;
        };
        if (point === 'clock') {
          f.prisma.getDatabaseNow.mockImplementationOnce(async () => {
            await delayed();
            return new Date('2026-06-01');
          });
        } else {
          f.boundarySchedule.buildBoundaryJobs.mockImplementationOnce(async () => {
            await delayed();
            return [{ name: `${BOUNDARY_JOB_PREFIX}:late`, runAt: new Date('2099-01-01') }];
          });
        }
        const work =
          entry === 'refresh'
            ? f.service.refreshBoundarySchedules()
            : entry === 'bootstrap'
              ? f.service.onApplicationBootstrap()
              : vi.advanceTimersByTimeAsync(1_000);
        settled = work.then(
          () => null,
          (reason: unknown) => reason,
        );
        await vi.advanceTimersByTimeAsync(0);
        void f.service.onModuleDestroy();
        void f.service.onModuleDestroy();
        addCron.mockClear();
        addInterval.mockClear();
        release();
        expect(await settled).toBe(outcome === 'reject' && entry !== 'periodic' ? error : null);
        await vi.advanceTimersByTimeAsync(0);

        expect(mockCronJobs).toHaveLength(constructed);
        expect(addCron).not.toHaveBeenCalled();
        expect(addInterval).not.toHaveBeenCalled();
        expect([...f.cronJobs.keys()]).toEqual(['external-cron']);
        expect(f.cronJobs.get('external-cron')).toBe(externalCron);
        expect([...f.intervals.keys()]).toEqual(['external-interval']);
        expect(f.intervals.get('external-interval')).toBe(externalInterval);
        expect(vi.getTimerCount()).toBe(1);
        expect(f.backgroundJobMetrics.recordFailed).toHaveBeenCalledTimes(
          entry === 'periodic' && outcome === 'reject' ? 1 : 0,
        );
        if (entry === 'periodic') {
          // A sweep already admitted before destroy is not cancelled by the timer gate.
          expect(f.run).toHaveBeenCalledTimes(outcome === 'resolve' ? 2 : 1);
        }
      } finally {
        release();
        await settled;
        await vi.advanceTimersByTimeAsync(0);
        void f.service.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        log.mockRestore();
      }
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'pending boundary task %s 뒤에도 종료 후 cron을 잠깐이라도 start하지 않는다',
    async (outcome) => {
      vi.useFakeTimers();
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const f = createScheduledFixture();
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let work: Promise<void> | undefined;
      try {
        await f.service.onApplicationBootstrap();
        const constructed = mockCronJobs.length;
        const addCron = vi.spyOn(f.registry, 'addCronJob');
        f.run.mockImplementationOnce(async () => {
          await pending;
          if (outcome === 'reject') throw new Error('task failed');
          return [];
        });
        work = f.boundaryTick();
        await vi.advanceTimersByTimeAsync(0);
        expect(f.run).toHaveBeenCalledTimes(2);
        void f.service.onModuleDestroy();
        release();
        await work;
        // The callback's finally can delete a late job again: registry-empty alone is insufficient.
        expect(mockCronJobs).toHaveLength(constructed);
        expect(addCron).not.toHaveBeenCalled();
        expect(f.cronJobs.size).toBe(0);
        expect(f.backgroundJobMetrics.recordFailed).toHaveBeenCalledTimes(
          outcome === 'reject' ? 1 : 0,
        );
      } finally {
        release();
        await Promise.allSettled([work]);
        void f.service.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        log.mockRestore();
      }
    },
  );

  it('destroy 뒤 bootstrap/refresh/기존 callback은 재등록하지 않고 manual runner 의미는 유지한다', async () => {
    vi.useFakeTimers();
    const f = createScheduledFixture();
    try {
      await f.service.onApplicationBootstrap();
      const callback = f.cronJobs.values().next().value?.onTick;
      expect(callback).toBeDefined();
      const constructed = mockCronJobs.length;
      void f.service.onModuleDestroy();
      void f.service.onModuleDestroy();
      await f.service.onApplicationBootstrap();
      await f.service.refreshBoundarySchedules();
      await callback?.();
      expect(mockCronJobs).toHaveLength(constructed);
      expect(f.cronJobs.size).toBe(0);
      expect(f.intervals.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(f.run).toHaveBeenCalledOnce();
      await f.service.runSweep();
      await f.service.runPeriodicSweep();
      await f.service.runBoundarySweep();
      expect(f.run).toHaveBeenCalledTimes(4);
      // A manual run reports a failed task in its result and records no scheduled-run metric.
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      f.backgroundJobMetrics.recordFailed.mockClear();
      f.run.mockRejectedValueOnce(new Error('manual failure'));
      await expect(f.service.runSweep()).resolves.toMatchObject({
        failedTasks: ['participantBackfill'],
      });
      expect(f.backgroundJobMetrics.recordFailed).not.toHaveBeenCalled();
      log.mockRestore();
    } finally {
      void f.service.onModuleDestroy();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it.each([true, false])(
    'bootstrap enabled=%s인 schedule만 실행하고 destroy는 현재 timer를 제거한다',
    async (enabled) => {
      vi.useFakeTimers();
      const { service, run, boundarySchedule, cronJobs, intervals } =
        createScheduledFixture(enabled);
      try {
        await service.onApplicationBootstrap();
        expect(intervals.size).toBe(enabled ? 1 : 0);
        expect(cronJobs.size).toBe(enabled ? 1 : 0);
        expect(vi.getTimerCount()).toBe(enabled ? 1 : 0);
        expect(run).toHaveBeenCalledTimes(enabled ? 1 : 0);
        expect(boundarySchedule.buildBoundaryJobs).toHaveBeenCalledTimes(enabled ? 2 : 0);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(run).toHaveBeenCalledTimes(enabled ? 2 : 0);
        void service.onModuleDestroy();
        expect(intervals.size).toBe(0);
        expect(cronJobs.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(run).toHaveBeenCalledTimes(enabled ? 2 : 0);
        expect(boundarySchedule.buildBoundaryJobs).toHaveBeenCalledTimes(enabled ? 3 : 0);
      } finally {
        void service.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    },
  );

  it.each(['periodic', 'boundary'] as const)(
    '%s task가 pending이면 반대 scheduled entry는 task를 중복 실행하지 않는다',
    async (firstMode) => {
      vi.useFakeTimers();
      const { service, run, backgroundJobMetrics, boundaryTick } = createScheduledFixture();
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let boundaryWork: Promise<void> | undefined;
      try {
        await service.onApplicationBootstrap();
        run.mockClear().mockImplementationOnce(async () => {
          await pending;
          return [];
        });
        backgroundJobMetrics.recordSucceeded.mockClear();
        if (firstMode === 'periodic') await vi.advanceTimersByTimeAsync(1_000);
        else {
          boundaryWork = boundaryTick();
          await vi.advanceTimersByTimeAsync(0);
        }
        expect(run).toHaveBeenCalledOnce();
        expect(backgroundJobMetrics.recordSucceeded).not.toHaveBeenCalled();

        if (firstMode === 'periodic') {
          boundaryWork = boundaryTick();
          await boundaryWork;
        } else await vi.advanceTimersByTimeAsync(1_000);
        expect(run).toHaveBeenCalledOnce();
        // Boundary post-tick refresh is outside the running guard; only task exclusion is asserted.
        release();
        await boundaryWork;
        await vi.advanceTimersByTimeAsync(0);
        expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(run).toHaveBeenCalledTimes(2);
        expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledTimes(2);
        expect(backgroundJobMetrics.recordFailed).not.toHaveBeenCalled();
      } finally {
        release();
        await Promise.allSettled([boundaryWork]);
        await vi.advanceTimersByTimeAsync(0);
        void service.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ['periodic', 'clock'],
    ['periodic', 'refresh'],
    ['periodic', 'task'],
    ['boundary', 'task'],
  ] as const)(
    '%s의 %s 실패 후 다음 scheduled tick은 다시 sweep한다',
    async (mode, failurePoint) => {
      vi.useFakeTimers();
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const { service, prisma, run, boundarySchedule, backgroundJobMetrics, boundaryTick } =
        createScheduledFixture();
      const error = new Error(`${failurePoint} unavailable`);
      try {
        await service.onApplicationBootstrap();
        expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledExactlyOnceWith(
          'lifecycle_sweep',
        );
        run.mockClear();
        backgroundJobMetrics.recordSucceeded.mockClear();
        if (failurePoint === 'clock') prisma.getDatabaseNow.mockRejectedValueOnce(error);
        else if (failurePoint === 'refresh')
          boundarySchedule.buildBoundaryJobs.mockRejectedValueOnce(error);
        else run.mockRejectedValueOnce(error);
        if (mode === 'periodic') await vi.advanceTimersByTimeAsync(1_000);
        else await boundaryTick();

        // A task failure is caught by the task runner; a clock or schedule failure ends the run.
        expect(log).toHaveBeenCalledExactlyOnceWith(
          failurePoint === 'task'
            ? 'lifecycle_sweep task participantBackfill failed'
            : `Lifecycle ${mode} sweep failed`,
          error.stack,
        );
        if (failurePoint === 'task') {
          expect(backgroundJobMetrics.recordTaskFailed).toHaveBeenCalledExactlyOnceWith(
            'lifecycle_sweep',
            'participantBackfill',
          );
        } else {
          expect(backgroundJobMetrics.recordTaskFailed).not.toHaveBeenCalled();
        }
        // The shared background job metric counts the failed run and keeps the last success.
        expect(backgroundJobMetrics.recordFailed).toHaveBeenCalledExactlyOnceWith(
          'lifecycle_sweep',
        );
        expect(backgroundJobMetrics.recordSucceeded).not.toHaveBeenCalled();
        expect(run).toHaveBeenCalledTimes(failurePoint === 'task' ? 1 : 0);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(run).toHaveBeenCalledTimes(failurePoint === 'task' ? 2 : 1);
        expect(backgroundJobMetrics.recordFailed).toHaveBeenCalledOnce();
        expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledExactlyOnceWith(
          'lifecycle_sweep',
        );
      } finally {
        void service.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        log.mockRestore();
      }
    },
  );

  it('refreshes only lifecycle boundary cron jobs through the boundary schedule port', async () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    const boundarySchedule = {
      buildBoundaryJobs: vi.fn().mockResolvedValue([
        {
          name: `${BOUNDARY_JOB_PREFIX}:season-1:matching-start`,
          runAt: new Date('2099-01-01T00:00:00.000Z'),
        },
      ]),
    };
    const cronJobs = new Map<string, unknown>([
      [`${BOUNDARY_JOB_PREFIX}:season-old:season-end-next-day`, {}],
      ['external-job', {}],
    ]);
    const schedulerRegistry = {
      getCronJobs: vi.fn(() => cronJobs),
      deleteCronJob: vi.fn((name: string) => cronJobs.delete(name)),
      addCronJob: vi.fn((name: string, job: unknown) => cronJobs.set(name, job)),
      doesExist: vi.fn().mockReturnValue(false),
      addInterval: vi.fn(),
      deleteInterval: vi.fn(),
    };
    const service = new LifecycleSweepService(
      { getDatabaseNow: vi.fn().mockResolvedValue(now) } as never,
      [],
      boundarySchedule,
      schedulerRegistry as never,
      { sweepEnabled: true, sweepIntervalMs: 1_000, disabledTasks: new Set<string>() },
      createJobLock() as never,
    );

    await service.refreshBoundarySchedules(now);

    expect(boundarySchedule.buildBoundaryJobs).toHaveBeenCalledWith(now);
    expect(schedulerRegistry.deleteCronJob).toHaveBeenCalledWith(
      `${BOUNDARY_JOB_PREFIX}:season-old:season-end-next-day`,
    );
    expect(schedulerRegistry.deleteCronJob).not.toHaveBeenCalledWith('external-job');
    expect(mockCronJobs).toHaveLength(1);
    expect(schedulerRegistry.addCronJob).toHaveBeenCalledWith(
      `${BOUNDARY_JOB_PREFIX}:season-1:matching-start`,
      mockCronJobs[0],
    );
    expect(mockCronJobs[0]?.start).toHaveBeenCalledTimes(1);
  });

  it('does not build boundary jobs when lifecycle sweep is disabled', async () => {
    const boundarySchedule = { buildBoundaryJobs: vi.fn() };
    const schedulerRegistry = {
      getCronJobs: vi.fn(() => new Map()),
      deleteCronJob: vi.fn(),
      addCronJob: vi.fn(),
      doesExist: vi.fn().mockReturnValue(false),
      addInterval: vi.fn(),
      deleteInterval: vi.fn(),
    };
    const service = new LifecycleSweepService(
      { getDatabaseNow: vi.fn() } as never,
      [],
      boundarySchedule,
      schedulerRegistry as never,
      { sweepEnabled: false, sweepIntervalMs: 1_000, disabledTasks: new Set<string>() },
      createJobLock() as never,
    );

    await service.refreshBoundarySchedules(new Date('2026-06-01T00:00:00.000Z'));

    expect(boundarySchedule.buildBoundaryJobs).not.toHaveBeenCalled();
    expect(schedulerRegistry.addCronJob).not.toHaveBeenCalled();
  });

  it('cleans up the periodic interval and lifecycle boundary cron jobs on module destroy', () => {
    const cronJobs = new Map<string, unknown>([
      [`${BOUNDARY_JOB_PREFIX}:season-1:matching-start`, {}],
      ['external-job', {}],
    ]);
    const schedulerRegistry = {
      getCronJobs: vi.fn(() => cronJobs),
      deleteCronJob: vi.fn((name: string) => cronJobs.delete(name)),
      doesExist: vi.fn(
        (kind: string, name: string) => kind === 'interval' && name === 'lifecycle-periodic-sweep',
      ),
      deleteInterval: vi.fn(),
      addCronJob: vi.fn(),
      addInterval: vi.fn(),
    };
    const service = new LifecycleSweepService(
      { getDatabaseNow: vi.fn() } as never,
      [],
      { buildBoundaryJobs: vi.fn() },
      schedulerRegistry as never,
      { sweepEnabled: true, sweepIntervalMs: 1_000, disabledTasks: new Set<string>() },
      createJobLock() as never,
    );

    void service.onModuleDestroy();

    expect(schedulerRegistry.deleteInterval).toHaveBeenCalledWith('lifecycle-periodic-sweep');
    expect(schedulerRegistry.deleteCronJob).toHaveBeenCalledWith(
      `${BOUNDARY_JOB_PREFIX}:season-1:matching-start`,
    );
    expect(schedulerRegistry.deleteCronJob).not.toHaveBeenCalledWith('external-job');
  });
});

describe('LifecycleSweepService shutdown drain', () => {
  const DRAIN_TIMEOUT_MS = 20_000;

  beforeEach(() => {
    mockCronJobs.length = 0;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function startPendingPeriodicSweep(f: ReturnType<typeof createScheduledFixture>) {
    await f.service.onApplicationBootstrap();
    let finish!: (outcome: 'resolve' | 'reject') => void;
    f.run.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finish = (outcome) =>
            outcome === 'resolve' ? resolve([]) : reject(new Error('task failed'));
        }),
    );
    await vi.advanceTimersByTimeAsync(1_000);
    expect(f.run).toHaveBeenCalledTimes(2);
    return (outcome: 'resolve' | 'reject') => finish(outcome);
  }

  it.each(['resolve', 'reject'] as const)(
    'waits for an in-progress scheduled sweep that ends with %s before finishing destroy',
    async (outcome) => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const f = createScheduledFixture();
      const finish = await startPendingPeriodicSweep(f);
      const settled = vi.fn();

      const destroyed = Promise.resolve(f.service.onModuleDestroy()).then(settled);
      await vi.advanceTimersByTimeAsync(DRAIN_TIMEOUT_MS - 1);
      expect(settled).not.toHaveBeenCalled();

      finish(outcome);
      await destroyed;

      expect(settled).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('stops waiting at the upper bound and logs a bounded warning', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const f = createScheduledFixture();
    await startPendingPeriodicSweep(f);
    const settled = vi.fn();

    const destroyed = Promise.resolve(f.service.onModuleDestroy()).then(settled);
    await vi.advanceTimersByTimeAsync(DRAIN_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await destroyed;

    expect(settled).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      `Lifecycle sweep still running after ${DRAIN_TIMEOUT_MS}ms shutdown wait.`,
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait or start a timer when no scheduled sweep is running', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const f = createScheduledFixture();
    await f.service.onApplicationBootstrap();

    await f.service.onModuleDestroy();

    expect(warn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('LifecycleSweepService job lock', () => {
  beforeEach(() => {
    mockCronJobs.length = 0;
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('잠금이 없으면 예약 실행을 돌리지 않고, 잠금을 쥐는 때 바로 한 번 돌린다', async () => {
    const f = createScheduledFixture();
    f.jobLock.held = false;

    await f.service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(1_000);
    await f.boundaryTick();
    expect(f.run).not.toHaveBeenCalled();
    expect(f.backgroundJobMetrics.recordSucceeded).not.toHaveBeenCalled();

    f.jobLock.acquire();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.run).toHaveBeenCalledOnce();
    expect(f.jobLock.track).toHaveBeenCalledOnce();
    void f.service.onModuleDestroy();
  });

  it('손으로 부른 실행은 잠금을 묻지 않는다', async () => {
    const f = createScheduledFixture();
    f.jobLock.held = false;

    await f.service.runSweep();

    expect(f.run).toHaveBeenCalledOnce();
  });
});
