'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import type { LoadState } from '@/screens/ui/model/loadState';
import { afterSkeleton } from './skeletonRest';

/** How long a read runs before the page says the connection is slow. */
export const SLOW_READ_MS = 5_000;

/** A read's state, with what the service answered when it refused. */
export type PageRead<T> =
  | Exclude<LoadState<T>, { readonly status: 'unavailable' }>
  | { readonly status: 'unavailable'; readonly refusal?: AccountRefusal };

// One read of a service page: it starts once `when` holds, says the connection is slow after five seconds, and runs
// again on `retry`. `onRefused` answers whether it took the refusal (the member was sent away or reads as signed out),
// and then the state stays. `read` and `onRefused` keep their identity between renders.
//
// Another `read` reads another thing in the same place (another kind of a list). What the last one gave stays, marked
// `stale` with the phase of the new read, until that is answered or fails; anything but a value makes way for the new
// read at once.
export function usePageRead<T>(
  read: (signal: AbortSignal) => Promise<AccountResult<T>>,
  {
    when = true,
    onRefused,
  }: { when?: boolean; onRefused?: (refusal: AccountRefusal) => boolean } = {},
) {
  const [attempt, setAttempt] = useState(0);
  // `from` is the read the state came from, and `slow` a read that runs long while that one's value stays.
  const [held, setHeld] = useState<{ from: typeof read; state: PageRead<T>; slow?: typeof read }>({
    from: read,
    state: { status: 'loading' },
  });
  const kept = held.from !== read && held.state.status === 'ready';
  const stale: false | 'loading' | 'slow' = kept && (held.slow === read ? 'slow' : 'loading');
  const state: PageRead<T> = held.from === read || kept ? held.state : { status: 'loading' };

  useEffect(() => {
    if (!when) return;
    const controller = new AbortController();
    const settle = (next: PageRead<T>) => setHeld({ from: read, state: next });
    const slow = setTimeout(
      () =>
        setHeld((current) => {
          if (current.from !== read && current.state.status === 'ready')
            return { ...current, slow: read };
          return current.from !== read || current.state.status === 'loading'
            ? { from: read, state: { status: 'slow' } }
            : current;
        }),
      SLOW_READ_MS,
    );
    read(controller.signal)
      .then(
        (answer) =>
          afterSkeleton(() => {
            if (controller.signal.aborted) return;
            if (answer.ok) settle({ status: 'ready', value: answer.data });
            else if (!onRefused?.(answer)) settle({ status: 'unavailable', refusal: answer });
          }),
        () =>
          afterSkeleton(() => {
            if (!controller.signal.aborted) settle({ status: 'unavailable' });
          }),
      )
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [attempt, onRefused, read, when]);

  const retry = useCallback(() => {
    setHeld({ from: read, state: { status: 'loading' } });
    setAttempt((current) => current + 1);
  }, [read]);

  /** Puts what an action answered into the value on the page, unless another read has taken its place. */
  const change = useCallback(
    (next: (value: T) => T) =>
      setHeld((current) =>
        current.from === read && current.state.status === 'ready'
          ? { from: read, state: { status: 'ready', value: next(current.state.value) } }
          : current,
      ),
    [read],
  );

  return { state, stale, retry, change };
}

/** The same phase of a read with the value a screen draws. */
export function readAs<From, To>(state: LoadState<From>, draw: (value: From) => To): LoadState<To> {
  return state.status === 'ready' ? { status: 'ready', value: draw(state.value) } : state;
}

/** readAs for one record's page: a record the service does not find (gone, or another member's) reads as missing. */
export function readRecordAs<From, To>(
  state: PageRead<From>,
  draw: (value: From) => To,
): LoadState<To> | { readonly status: 'missing' } {
  if (state.status === 'unavailable' && state.refusal?.status === 404) return { status: 'missing' };
  return readAs(state, draw);
}
