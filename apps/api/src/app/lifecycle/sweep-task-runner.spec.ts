import { describe, expect, it, vi } from 'vitest';
import { createSweepTaskRunner, type SweepTask } from './sweep-task-runner.js';

interface Results {
  first: number;
  second: number;
  third: number;
}

const now = new Date('2026-06-01T00:00:00.000Z');

function makeTask(
  name: keyof Results,
  calls: string[],
  options: {
    result?: number;
    error?: Error;
    onRun?: () => void;
    observeDisabled?: () => void;
  } = {},
): SweepTask<keyof Results> {
  return makeObservedTask(name, calls, options).task;
}

function makeObservedTask(
  name: keyof Results,
  calls: string[],
  options: {
    result?: number;
    error?: Error;
    onRun?: () => void;
    observeDisabled?: () => void;
  } = {},
) {
  const run = vi.fn<(now: Date, runDeadlineMs: number) => Promise<number>>(() => {
    calls.push(name);
    options.onRun?.();
    return options.error ? Promise.reject(options.error) : Promise.resolve(options.result ?? 0);
  });
  const task: SweepTask<keyof Results> = { name, run };
  if (options.observeDisabled) {
    const observe = options.observeDisabled;
    task.observeDisabled = () => {
      calls.push(`observe:${name}`);
      observe();
      return Promise.resolve();
    };
  }
  return { task, run };
}

describe('createSweepTaskRunner', () => {
  it('작업을 순서대로 돌리고 끝난 결과를 작업 이름으로 모은다', async () => {
    const calls: string[] = [];
    const runner = createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [
        makeTask('first', calls, { result: 1 }),
        makeTask('second', calls, { result: 2 }),
        makeTask('third', calls, { result: 3 }),
      ],
      disabledTasks: new Set(),
      logger: { error: vi.fn() },
    });

    await expect(runner.run(now)).resolves.toEqual({
      ranAt: now.toISOString(),
      results: { first: 1, second: 2, third: 3 },
      failedTasks: [],
      disabledTasks: [],
      deferredTasks: [],
    });
    expect(calls).toEqual(['first', 'second', 'third']);
  });

  it('시간 상한이 없으면 작업에 끝없는 마감을, 있으면 시작 시각에 상한을 더한 마감을 준다', async () => {
    const unlimited = makeObservedTask('first', []);
    await createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [unlimited.task],
      disabledTasks: new Set(),
      logger: { error: vi.fn() },
    }).run(now);
    expect(unlimited.run).toHaveBeenCalledWith(now, Number.POSITIVE_INFINITY);

    const limited = makeObservedTask('first', []);
    await createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [limited.task],
      disabledTasks: new Set(),
      runTimeLimitMs: 120_000,
      logger: { error: vi.fn() },
      clock: () => 1_000,
    }).run(now);
    expect(limited.run).toHaveBeenCalledWith(now, 121_000);
  });

  it('한 작업이 실패해도 뒤 작업을 돌리고 실패 작업을 log와 결과에 남긴다', async () => {
    const calls: string[] = [];
    const logger = { error: vi.fn() };
    const runner = createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [
        makeTask('first', calls, { result: 1 }),
        makeTask('second', calls, { error: new Error('second down') }),
        makeTask('third', calls, { result: 3 }),
      ],
      disabledTasks: new Set(),
      logger,
    });

    const result = await runner.run(now);

    expect(calls).toEqual(['first', 'second', 'third']);
    expect(result.results).toEqual({ first: 1, third: 3 });
    expect(result.failedTasks).toEqual(['second']);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      'test_sweep task second failed',
      expect.stringContaining('second down'),
    );
  });

  it('꺼진 작업은 돌리지 않고, 관측 hook이 있으면 그것만 부른다', async () => {
    const calls: string[] = [];
    const runner = createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [
        makeTask('first', calls, { result: 1, observeDisabled: () => undefined }),
        makeTask('second', calls, { result: 2 }),
        makeTask('third', calls, { result: 3 }),
      ],
      disabledTasks: new Set(['first', 'second']),
      logger: { error: vi.fn() },
    });

    const result = await runner.run(now);

    expect(calls).toEqual(['observe:first', 'third']);
    expect(result.disabledTasks).toEqual(['first', 'second']);
    expect(result.results).toEqual({ third: 3 });
    expect(result.failedTasks).toEqual([]);
  });

  it('꺼진 작업의 관측이 실패하면 꺼짐과 실패에 함께 남고 뒤 작업은 돈다', async () => {
    const calls: string[] = [];
    const logger = { error: vi.fn() };
    const runner = createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [
        makeTask('first', calls, {
          observeDisabled: () => {
            throw new Error('deadline query down');
          },
        }),
        makeTask('second', calls, { result: 2 }),
      ],
      disabledTasks: new Set(['first']),
      logger,
    });

    const result = await runner.run(now);

    expect(result.disabledTasks).toEqual(['first']);
    expect(result.failedTasks).toEqual(['first']);
    expect(result.results).toEqual({ second: 2 });
    expect(logger.error).toHaveBeenCalledWith(
      'test_sweep task first failed',
      expect.stringContaining('deadline query down'),
    );
  });

  it('실행 시간 상한이 지나면 남은 작업을 미루고, 다음 실행은 미룬 첫 작업부터 한 바퀴 돈다', async () => {
    let clock = 0;
    const calls: string[] = [];
    const runner = createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [
        makeTask('first', calls, { result: 1, onRun: () => (clock += 150_000) }),
        makeTask('second', calls, { result: 2 }),
        makeTask('third', calls, { result: 3 }),
      ],
      disabledTasks: new Set(),
      runTimeLimitMs: 120_000,
      logger: { error: vi.fn() },
      clock: () => clock,
    });

    const firstRun = await runner.run(now);
    expect(firstRun.results).toEqual({ first: 1 });
    expect(firstRun.deferredTasks).toEqual(['second', 'third']);

    const secondRun = await runner.run(now);
    expect(calls).toEqual(['first', 'second', 'third', 'first']);
    expect(secondRun.results).toEqual({ second: 2, third: 3, first: 1 });
    expect(secondRun.deferredTasks).toEqual([]);

    // The second run used up its limit inside `first`, the last task of its order, so nothing was deferred and
    // the third run starts at the top again.
    clock = 0;
    calls.length = 0;
    await runner.run(now);
    expect(calls[0]).toBe('first');
  });

  it('미룬 작업이 없으면 다음 실행은 처음 작업부터 돈다', async () => {
    const calls: string[] = [];
    const runner = createSweepTaskRunner<Results>({
      sweep: 'test_sweep',
      tasks: [makeTask('first', calls), makeTask('second', calls)],
      disabledTasks: new Set(),
      runTimeLimitMs: 120_000,
      logger: { error: vi.fn() },
      clock: () => 0,
    });

    await runner.run(now);
    await runner.run(now);

    expect(calls).toEqual(['first', 'second', 'first', 'second']);
  });
});
