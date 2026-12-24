import { describe, expect, it } from 'vitest';
import { FixedWindowBuckets } from './fixed-window-buckets.js';

const WINDOW_MS = 60_000;

function count(buckets: FixedWindowBuckets, key: string, nowMs: number, windowMs = WINDOW_MS) {
  const bucket = buckets.read(key, windowMs, nowMs);
  buckets.add(key, windowMs, bucket);
  return bucket.count + 1;
}

describe('FixedWindowBuckets', () => {
  it('window 안에서는 이어 세고 window가 끝나면 처음부터 센다', () => {
    const buckets = new FixedWindowBuckets();

    expect(count(buckets, 'a', 1_000)).toBe(1);
    expect(count(buckets, 'a', 1_000 + WINDOW_MS - 1)).toBe(2);
    expect(count(buckets, 'a', 1_000 + WINDOW_MS)).toBe(1);
  });

  it('window가 끝난 key는 다른 key를 읽을 때 지워져 쌓이지 않는다', () => {
    const buckets = new FixedWindowBuckets();
    for (let index = 0; index < 1_000; index += 1) count(buckets, `old-${index}`, 1_000);
    expect(buckets.size).toBe(1_000);

    count(buckets, 'new', 1_000 + WINDOW_MS);

    expect(buckets.size).toBe(1);
  });

  it('정리할 때 아직 window 안인 key의 수는 남긴다', () => {
    const buckets = new FixedWindowBuckets();
    count(buckets, 'short', 1_000);
    count(buckets, 'long', 1_000, WINDOW_MS * 10);

    expect(count(buckets, 'other', 1_000 + WINDOW_MS)).toBe(1);

    expect(buckets.size).toBe(2);
    expect(count(buckets, 'long', 1_000 + WINDOW_MS, WINDOW_MS * 10)).toBe(2);
  });

  it('읽기만 하면 key를 남기지 않는다', () => {
    const buckets = new FixedWindowBuckets();

    buckets.read('a', WINDOW_MS, 1_000);

    expect(buckets.size).toBe(0);
  });
});
