import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthCountdown } from '../useAuthCountdown';

describe('useAuthCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts down to zero and can start over', () => {
    const { result } = renderHook(() => useAuthCountdown(3));
    act(() => result.current.start());
    expect(result.current).toMatchObject({ countdown: 3, isActive: true });

    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current.countdown).toBe(2);
    act(() => void vi.advanceTimersByTime(2000));
    expect(result.current).toMatchObject({ countdown: 0, isActive: false });

    act(() => result.current.start(7));
    expect(result.current.countdown).toBe(7);
    act(() => result.current.stop());
    expect(result.current.countdown).toBe(0);
  });

  it('shows the time that is really left on the return from the background', () => {
    const { result } = renderHook(() => useAuthCountdown(600));
    act(() => result.current.start());

    // A browser stops a hidden page's timers: the clock moves on and no tick runs.
    vi.setSystemTime(Date.now() + 240_000);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current.countdown).toBe(360);

    vi.setSystemTime(Date.now() + 400_000);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(result.current.isActive).toBe(false);
  });
});
