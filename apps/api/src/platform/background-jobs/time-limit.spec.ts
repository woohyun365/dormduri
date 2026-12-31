import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runWithTimeLimit } from './time-limit.js';

const limit = { timeoutMs: 1_000, onTimeout: () => new Error('limit') };

describe('runWithTimeLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('한도 안에 끝나면 그 결과를 주고, 신호를 끊지 않고, timer를 남기지 않는다', async () => {
    let signal: AbortSignal | undefined;
    await expect(
      runWithTimeLimit((given) => {
        signal = given;
        return Promise.resolve('done');
      }, limit),
    ).resolves.toBe('done');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(signal?.aborted).toBe(false);
  });

  it('작업의 오류는 그대로 올린다', async () => {
    await expect(
      runWithTimeLimit(() => Promise.reject(new Error('rejected')), limit),
    ).rejects.toThrow('rejected');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('한도가 지나면 신호를 끊고, 끊긴 작업의 오류가 아니라 한도 오류로 끝낸다', async () => {
    let cut = 0;
    const run = runWithTimeLimit(
      (signal) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            cut += 1;
            reject(new Error('aborted'));
          });
        }),
      limit,
    );
    const ended = expect(run).rejects.toThrow('limit');
    await vi.advanceTimersByTimeAsync(999);
    expect(cut).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await ended;
    expect(cut).toBe(1);
  });
});
