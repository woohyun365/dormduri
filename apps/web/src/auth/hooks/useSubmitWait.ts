'use client';

import { useCallback, useState } from 'react';
import type { SubmitFailure, SubmitResult, SubmitWaitFailure } from '@/screens/auth';
import { useAuthCountdown } from './useAuthCountdown';

/**
 * The wait a refused submit came with (too many requests, the password-hash capacity). It runs on while the member
 * edits, as another value does not shorten it.
 */
export function useSubmitWait() {
  const { isActive, countdown, start: startCountdown } = useAuthCountdown();
  const [kind, setKind] = useState<SubmitWaitFailure['kind']>('capacity');

  const start = useCallback(
    (failure: SubmitFailure) => {
      if (failure.kind !== 'capacity' && failure.kind !== 'throttled') return;
      setKind(failure.kind);
      startCountdown(failure.retryAfterSeconds);
    },
    [startCountdown],
  );

  /** What the screen shows: the running wait, or else the last failure. */
  const resultOf = (failure: SubmitFailure | null): SubmitResult | null => {
    if (isActive) return { kind, waitSeconds: countdown };
    // The capacity sentence holds no time, so it stays after the wait, until the next try or edit; the limit's says
    // the submit is held, which stops being true.
    return failure && failure.kind !== 'throttled' ? { kind: failure.kind, waitSeconds: 0 } : null;
  };

  return { start, resultOf };
}
