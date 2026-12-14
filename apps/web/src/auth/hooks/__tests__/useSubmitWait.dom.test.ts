import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubmitFailure } from '@/screens/auth';
import { useSubmitWait } from '../useSubmitWait';

describe('useSubmitWait', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each(['network', 'server'] as const)('shows a %s failure with no wait', (kind) => {
    const { result } = renderHook(() => useSubmitWait());
    act(() => result.current.start({ kind }));
    expect(result.current.resultOf({ kind })).toEqual({ kind, waitSeconds: 0 });
  });

  it('counts a wait down, also after the failure was cleared by an edit', () => {
    const { result } = renderHook(() => useSubmitWait());
    act(() => result.current.start({ kind: 'throttled', retryAfterSeconds: 3 }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current.resultOf(null)).toEqual({ kind: 'throttled', waitSeconds: 2 });
  });

  it.each([
    ['drops the limit, which no longer holds', 'throttled', null],
    [
      'keeps the capacity sentence, which names no time',
      'capacity',
      { kind: 'capacity', waitSeconds: 0 },
    ],
  ] as const)('%s when the wait ends', (_name, kind, shown) => {
    const failure: SubmitFailure = { kind, retryAfterSeconds: 2 };
    const { result } = renderHook(() => useSubmitWait());
    act(() => result.current.start(failure));
    act(() => void vi.advanceTimersByTime(2000));
    expect(result.current.resultOf(failure)).toEqual(shown);
  });
});
