import { useCallback, useEffect, useRef, useState } from 'react';

function secondsUntil(deadline: number): number {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

/**
 * Seconds left until a deadline. The count is read from the clock and not from the ticks, as a browser slows or stops
 * the timers of a page in the background: a member who comes back from the mail app sees the time that is really left.
 */
export function useAuthCountdown(initialSeconds = 0) {
  const [countdown, setCountdown] = useState(0);
  const deadlineRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTicks = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
  }, []);

  const tick = useCallback(() => {
    if (deadlineRef.current === null) return;
    const left = secondsUntil(deadlineRef.current);
    setCountdown(left);
    if (left > 0) return;
    deadlineRef.current = null;
    clearTicks();
  }, [clearTicks]);

  useEffect(() => {
    document.addEventListener('visibilitychange', tick);
    return () => {
      document.removeEventListener('visibilitychange', tick);
      clearTicks();
    };
  }, [clearTicks, tick]);

  const start = useCallback(
    (seconds: number = initialSeconds) => {
      clearTicks();
      deadlineRef.current = Date.now() + seconds * 1000;
      setCountdown(seconds);
      intervalRef.current = setInterval(tick, 1000);
    },
    [clearTicks, initialSeconds, tick],
  );

  const stop = useCallback(() => {
    clearTicks();
    deadlineRef.current = null;
    setCountdown(0);
  }, [clearTicks]);

  return { countdown, isActive: countdown > 0, start, stop };
}
