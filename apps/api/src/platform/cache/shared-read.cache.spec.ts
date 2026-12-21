import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharedReadCache } from './shared-read.cache.js';

describe('SharedReadCache', () => {
  let monotonicMs = 0;

  beforeEach(() => {
    monotonicMs = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonicMs);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('읽는 동안 정한 이른 끝에 답을 다시 읽고, 창보다 늦은 끝은 창을 늘리지 않는다', async () => {
    const cache = new SharedReadCache({ ttlMs: 100, maxEntries: 2 });
    const early = vi.fn((endReuseAt: (monotonicMs: number) => void) => {
      endReuseAt(1_040);
      return Promise.resolve('이른 끝');
    });
    const late = vi.fn((endReuseAt: (monotonicMs: number) => void) => {
      endReuseAt(9_000);
      return Promise.resolve('늦은 끝');
    });

    await cache.read('early', early);
    await cache.read('late', late);
    monotonicMs = 1_039;
    await cache.read('early', early);
    expect(early).toHaveBeenCalledTimes(1);

    monotonicMs = 1_040;
    await cache.read('early', early);
    expect(early).toHaveBeenCalledTimes(2);

    monotonicMs = 1_099;
    await cache.read('late', late);
    expect(late).toHaveBeenCalledTimes(1);
    monotonicMs = 1_100;
    await cache.read('late', late);
    expect(late).toHaveBeenCalledTimes(2);
  });

  it('읽기가 도는 동안 창이 지나면 다음 요청은 새로 읽고, 늦게 실패한 앞 읽기가 새 답을 지우지 않는다', async () => {
    const cache = new SharedReadCache({ ttlMs: 100, maxEntries: 2 });
    let fail: (error: Error) => void = () => undefined;
    const slow = cache.read(
      'key',
      () => new Promise<string>((_resolve, reject) => (fail = reject)),
    );

    monotonicMs = 1_100;
    const next = vi.fn(() => Promise.resolve('새 답'));
    await expect(cache.read('key', next)).resolves.toBe('새 답');
    fail(new Error('늦은 실패'));
    await expect(slow).rejects.toThrow('늦은 실패');

    await expect(cache.read('key', next)).resolves.toBe('새 답');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
