'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import type { LoadState } from '@/screens/ui/model/loadState';

/** How long a read runs before the page says the connection is slow. */
export const SLOW_READ_MS = 5_000;

/** A read's state, with what the service answered when it refused. */
export type PageRead<T> =
  | Exclude<LoadState<T>, { readonly status: 'unavailable' }>
  | { readonly status: 'unavailable'; readonly refusal?: AccountRefusal };

// One read of a service page: it starts once `when` holds, says the connection is slow after five seconds, and runs
// again on `retry`. `onRefused` answers whether it took the refusal (the member was sent away or reads as signed out),
// and then the state stays. `read` and `onRefused` keep their identity between renders.
export function usePageRead<T>(
  read: (signal: AbortSignal) => Promise<AccountResult<T>>,
  {
    when = true,
    onRefused,
  }: { when?: boolean; onRefused?: (refusal: AccountRefusal) => boolean } = {},
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PageRead<T>>({ status: 'loading' });

  useEffect(() => {
    if (!when) return;
    const controller = new AbortController();
    const slow = setTimeout(
      () => setState((current) => (current.status === 'loading' ? { status: 'slow' } : current)),
      SLOW_READ_MS,
    );
    read(controller.signal)
      .then(
        (answer) => {
          if (controller.signal.aborted) return;
          if (answer.ok) setState({ status: 'ready', value: answer.data });
          else if (!onRefused?.(answer)) setState({ status: 'unavailable', refusal: answer });
        },
        () => {
          if (!controller.signal.aborted) setState({ status: 'unavailable' });
        },
      )
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [attempt, onRefused, read, when]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  }, []);

  /** Puts what an action answered into the value on the page. */
  const change = useCallback(
    (next: (value: T) => T) =>
      setState((current) =>
        current.status === 'ready' ? { status: 'ready', value: next(current.value) } : current,
      ),
    [],
  );

  return { state, retry, change };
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
