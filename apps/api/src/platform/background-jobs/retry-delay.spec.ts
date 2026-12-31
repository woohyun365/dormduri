import { describe, expect, it } from 'vitest';
import { retryDelayMs } from './retry-delay.js';

describe('retryDelayMs', () => {
  it.each([
    [0, 1_000],
    [1, 1_000],
    [2, 2_000],
    [6, 32_000],
    [7, 60_000],
    [5_000, 60_000],
  ])('%i번째 시도 뒤에는 %ims를 기다린다(두 배씩, 상한까지)', (attempts, delayMs) => {
    expect(retryDelayMs(attempts, { baseMs: 1_000, maxMs: 60_000 })).toBe(delayMs);
  });

  it('두 배로 늘리는 횟수를 정하면 상한 전이라도 거기서 멈춘다', () => {
    const limits = { baseMs: 1_000, maxMs: 3_600_000, maxDoublings: 8 };
    expect([8, 9, 10, 50].map((attempts) => retryDelayMs(attempts, limits))).toEqual([
      128_000, 256_000, 256_000, 256_000,
    ]);
  });
});
