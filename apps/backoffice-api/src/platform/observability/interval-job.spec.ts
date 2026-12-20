import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntervalJob } from './interval-job.js';

describe('interval job', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs after the first delay and then on every interval, never two runs at once', async () => {
    vi.useFakeTimers();
    let release: () => void = () => undefined;
    const task = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const job = new IntervalJob(task, {
      enabled: true,
      intervalMs: 60_000,
      firstRunDelayMs: 5_000,
    });
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(task).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledTimes(1);
    // The first run is still in flight when the interval fires.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(task).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(task).toHaveBeenCalledTimes(2);
    release();
    await job.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a failed run and does nothing while disabled', async () => {
    vi.useFakeTimers();
    const failing = vi.fn(() => Promise.reject(new Error('read failed')));
    const job = new IntervalJob(failing, {
      enabled: true,
      intervalMs: 1_000,
      firstRunDelayMs: 1_000,
    });
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(failing.mock.calls.length).toBeGreaterThanOrEqual(2);
    await job.onModuleDestroy();

    const idle = vi.fn(() => Promise.resolve());
    const disabled = new IntervalJob(idle, {
      enabled: false,
      intervalMs: 1_000,
      firstRunDelayMs: 1,
    });
    disabled.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(idle).not.toHaveBeenCalled();
    await disabled.onModuleDestroy();
  });
});
