import type { BrowserSessionResolution } from '@repo/account-contract';
import { askNow, NotConnected, untilConnected } from '@/connection/untilConnected';
import { hearOtherTabs, memoryLogin, onLoginChangedElsewhere, tellSession } from '../pageMemory';
import { authApi } from './client';
import { checkingSession, loginChange } from './restricted-refusal';

export type SessionAnswer = Exclude<BrowserSessionResolution, { status: 'unavailable' }>;

// The one session check of this tab (AU-R76). The page on the screen (../hooks/useAuthSession.ts) and a call answered 401
// (./session-renewal.ts) ask here, and whoever asks while a check runs hears its answer. A check that got none is asked
// again behind the page until it is answered (@/connection/untilConnected.ts): it never says that it failed, and only its
// answer sends a member anywhere. It ends when nobody waits for it any more, but the request on its way is not cut then: its
// answer may carry the renewed login cookies. A login another tab changed meanwhile does cut it: it was asked with the one
// before, and its cookies could undo the change, so it is asked anew at once.
type Check = {
  answer: Promise<SessionAnswer | null>;
  /** Told of every attempt that failed. */
  readonly failed: Set<() => void>;
  askers: number;
  asking: boolean;
  /** The service refused the last attempt as one too many: nothing asks again before its time. */
  limited: boolean;
  readonly loop: AbortController;
  /** The request on its way. */
  request: AbortController;
  /** This tab's login changes: its answer counts for nothing and nothing is asked again. */
  cut: boolean;
};

let running: Check | null = null;

export const sessionCheckRuns = (): boolean => running !== null;

function begin(): Check {
  const check: Check = {
    answer: Promise.resolve(null),
    failed: new Set(),
    askers: 0,
    asking: false,
    limited: false,
    loop: new AbortController(),
    request: new AbortController(),
    cut: false,
  };
  hearOtherTabs();
  const ask = async () => {
    check.asking = true;
    try {
      for (;;) {
        // A check asked with the login a request is about to end would clear the cookies that request sets.
        for (let change = loginChange(); change && !check.cut; change = loginChange()) await change;
        if (check.cut) throw new NotConnected();
        const { signal } = (check.request = new AbortController());
        const changedElsewhere = () => signal.aborted && !check.cut;
        const session = await checkingSession(() => authApi.resolveSession(signal)).catch(
          (error: unknown) => {
            if (changedElsewhere()) return null;
            throw error;
          },
        );
        if (session === null || changedElsewhere()) continue;
        if (session.status === 'unavailable') throw new NotConnected(session.asked);
        if (!check.cut) tellSession(session);
        return session;
      }
    } finally {
      check.asking = false;
    }
  };
  check.answer = untilConnected(ask, {
    signal: check.loop.signal,
    onFailure: (error) => {
      check.limited = error instanceof NotConnected && error.asked.limited === true;
      check.failed.forEach((fail) => fail());
      stopUnasked(check);
    },
  }).then(
    (session) => {
      if (running === check) running = null;
      return session;
    },
    () => null,
  );
  return check;
}

function stop(check: Check): void {
  if (running === check) running = null;
  check.loop.abort();
}

function stopUnasked(check: Check): void {
  if (check.askers === 0) stop(check);
}

/** Ends the check and the request on its way, before this tab's login changes: its answer could undo that. */
export function cutSessionCheck(): void {
  if (!running) return;
  running.cut = true;
  running.request.abort();
  stop(running);
}

onLoginChangedElsewhere(() => running?.request.abort());

/**
 * Asks who the session is; null when no answer will come: `signal` was aborted, the check was cut or, with `once` (what a
 * member pressed waits for it), an attempt failed. `fresh` wants a check that begins after now.
 */
export async function askSession({
  signal,
  once = false,
  fresh = false,
}: {
  signal?: AbortSignal;
  once?: boolean;
  fresh?: boolean;
} = {}): Promise<SessionAnswer | null> {
  if (fresh) while (running && !signal?.aborted) await running.answer;
  if (signal?.aborted) return null;
  const check = (running ??= begin());
  if (once && !check.asking) {
    if (check.limited) return null;
    void askNow();
  }
  check.askers += 1;
  let give = () => {};
  const gone = new Promise<null>((resolve) => {
    give = () => resolve(null);
  });
  signal?.addEventListener('abort', give, { once: true });
  if (once) check.failed.add(give);
  try {
    return await Promise.race([check.answer, gone]);
  } finally {
    signal?.removeEventListener('abort', give);
    check.failed.delete(give);
    check.askers -= 1;
    // The page that opens next asks in the same turn.
    queueMicrotask(() => {
      if (!check.asking) stopUnasked(check);
    });
  }
}

/**
 * Whether a call may go out: at once while no check runs, else once it is answered and the values of the page were not
 * dropped. A page opened again shows its last values before its check is answered, so the member can press what acts on them;
 * with `once` such a call does not outwait an attempt that failed.
 */
export function sessionChecked(how: {
  signal?: AbortSignal;
  once: boolean;
}): true | Promise<boolean> {
  return running === null || afterCheck(how);
}

async function afterCheck(how: { signal?: AbortSignal; once: boolean }): Promise<boolean> {
  const login = memoryLogin();
  const answer = await askSession(how);
  return answer !== null && memoryLogin() === login;
}
