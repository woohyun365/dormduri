'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import type { LoadState } from '@/screens/ui/model/loadState';
import { SLOW_READ_MS } from '@/settings/hooks/useMember';

/** A read's state, with what the service answered when it refused. */
export type SupportRead<T> =
  | Exclude<LoadState<T>, { readonly status: 'unavailable' }>
  | { readonly status: 'unavailable'; readonly refusal?: AccountRefusal };

// One read of the help center: it starts once `when` holds, says the connection is slow after five seconds, and runs
// again on `retry`. `onRefused` answers whether it took the refusal (the member was sent away or reads as signed out),
// and then the state stays. `read` and `onRefused` keep their identity between renders.
export function useSupportRead<T>(
  read: (signal: AbortSignal) => Promise<AccountResult<T>>,
  {
    when = true,
    onRefused,
  }: { when?: boolean; onRefused?: (refusal: AccountRefusal) => boolean } = {},
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SupportRead<T>>({ status: 'loading' });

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
