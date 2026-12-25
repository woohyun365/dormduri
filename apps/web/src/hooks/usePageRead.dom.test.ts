import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SLOW_READ_MS, usePageRead } from './usePageRead';

type Answer = { ok: true; data: string };
const answered = (data: string) => () => Promise.resolve<Answer>({ ok: true, data });
const never = () => new Promise<Answer>(() => undefined);
const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// Another read in the same place (#1528): the value before stays until the new one is answered, however long it runs.
describe('usePageRead with another read', () => {
  it('keeps the value and says when the new read runs long', async () => {
    const first = answered('a');
    const { result, rerender } = renderHook(({ read }) => usePageRead(read), {
      initialProps: { read: first as () => Promise<Answer> },
    });
    await pass(0);
    expect(result.current).toMatchObject({ state: { status: 'ready', value: 'a' }, stale: false });

    rerender({ read: never });
    expect(result.current).toMatchObject({
      state: { status: 'ready', value: 'a' },
      stale: 'loading',
    });
    await pass(SLOW_READ_MS);
    expect(result.current).toMatchObject({ state: { status: 'ready', value: 'a' }, stale: 'slow' });

    // A third read starts its own wait, and its answer takes the place.
    const third = () =>
      new Promise<Answer>((resolve) => setTimeout(() => resolve({ ok: true, data: 'c' }), 1_000));
    rerender({ read: third });
    expect(result.current.stale).toBe('loading');
    await pass(1_000);
    expect(result.current).toMatchObject({ state: { status: 'ready', value: 'c' }, stale: false });
  });

  it('gives a failure its place, and a read before any value its own phases', async () => {
    const { result, rerender } = renderHook(({ read }) => usePageRead(read), {
      initialProps: { read: never as () => Promise<Answer> },
    });
    await pass(SLOW_READ_MS);
    expect(result.current).toMatchObject({ state: { status: 'slow' }, stale: false });
    rerender({ read: answered('b') });
    await pass(0);
    expect(result.current.state).toEqual({ status: 'ready', value: 'b' });
    rerender({ read: () => Promise.reject(new Error('offline')) });
    await pass(0);
    expect(result.current).toMatchObject({ state: { status: 'unavailable' }, stale: false });
  });
});
