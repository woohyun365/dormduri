'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import {
  amend,
  forget,
  memoryLogin,
  noMemoryLogin,
  onMemoryDropped,
  recall,
  remember,
  type Keep,
  type MemoryLogin,
} from '@/auth/pageMemory';
import { readUntilReached } from '@/connection/readUntilReached';
import { drawAroundBox } from '@/screens/ui/form/drawAroundBox';
import type { LoadState } from '@/screens/ui/model/loadState';
import { afterSkeleton } from './skeletonRest';

/** A read's state, with what the service answered when it refused. */
export type PageRead<T> =
  | Exclude<LoadState<T>, { readonly status: 'unavailable' }>
  | { readonly status: 'unavailable'; readonly refusal?: AccountRefusal };

type Read<T> = (signal: AbortSignal) => Promise<AccountResult<T>>;
type Held<T> = {
  /** The read the state came from. */
  readonly from: Read<T>;
  readonly state: PageRead<T>;
  /** The state is what the tab kept, not read by this page yet: which login it was kept for, or everyone's. */
  readonly kept?: MemoryLogin | 'everyone';
};

/** The login the tab's memory belongs to now; the page draws again when it changes. */
export const useMemoryLogin = (): MemoryLogin =>
  useSyncExternalStore(onMemoryDropped, memoryLogin, noMemoryLogin);

const loading = { status: 'loading' } as const;
const unavailable = { status: 'unavailable' } as const;
/** Refusals of a record that is not there, or no longer. */
const gone = new Set([400, 404]);

function open<T>(from: Read<T>, keep: Keep<T>): Held<T> {
  const last = recall(keep);
  if (keep === 'never' || !last) return { from, state: loading };
  return {
    from,
    state: { status: 'ready', value: last.value },
    kept: keep.everyone ? 'everyone' : memoryLogin(),
  };
}

// One read of a service page: it starts once `when` holds and runs again on `retry`. `onRefused` answers whether it took
// the refusal (the member was sent away or reads as signed out), and then the state stays. `read` and `onRefused` keep
// their identity between renders.
//
// `keep` says what the tab keeps of it (auth/pageMemory.ts). A page opened again shows what was read last from its first
// frame, `unchecked` until this page's own read is answered: that read runs as on the first time and takes its place. When
// it fails the last value stays, marked `failed`, until a read succeeds; a record that is gone leaves, and so does a value
// that must not be shown after a failure. Dropping the tab's values takes away one that is still `unchecked`.
//
// A read that did not reach the service is no failure of the page: what it shows stays and it is read again
// behind it until the service answers (`readUntilReached`). Only a last value that must not be shown after a failure
// leaves at once, and whoever waits for the value of now (`latest`) is told that there is none. A page that holds other
// values back until this one is there lets them go once this one is `unanswered`.
//
// A list that shows more than its first page gives `join`: what was read again joins what this page read before, so the rows
// under the member do not go away. What the tab kept is replaced.
//
// Another `read` reads another thing in the same place (another kind of a list). What the tab kept of it shows at once;
// without that, what the last one gave stays, marked `stale`, until the new read is answered or fails. Anything but a value
// makes way for the new read at once.
export function usePageRead<T>(
  read: Read<T>,
  {
    keep,
    when = true,
    onRefused,
    join,
  }: {
    keep: Keep<T>;
    when?: boolean;
    onRefused?: (refusal: AccountRefusal) => boolean;
    join?: (shown: T, now: T) => T;
  },
) {
  const login = useMemoryLogin();
  const [ask, setAsk] = useState({ attempt: 0, quiet: false });
  const [unanswered, setUnanswered] = useState(false);
  const [last, setHeld] = useState<Held<T>>(() => open(read, keep));
  let held = last;
  if (held.from !== read) {
    const next = open(read, keep);
    if (next.kept !== undefined) {
      held = next;
      setHeld(next);
    }
  }
  const dropped = typeof held.kept === 'number' && held.kept !== login;
  const stale = held.from !== read && held.state.status === 'ready' && !dropped;
  const shown = (held.from === read && !dropped) || stale;
  // A value dropped under its failure has no read on its way: the page says so, with the way to read again.
  const over =
    held.from === read &&
    dropped &&
    held.state.status === 'ready' &&
    held.state.failed &&
    !held.state.retrying;
  const state: PageRead<T> = shown ? held.state : over ? unavailable : loading;
  const unchecked = shown && !stale && held.kept !== undefined;
  const failed = state.status === 'ready' && state.failed === true;

  // What the page changed since its read went out may not be in the answer, so that answer is asked for again.
  const changes = useRef(0);
  const keeping = useRef(keep);
  const joining = useRef(join);
  const shows = useRef(false);
  const waiting = useRef<((value: T | null) => void)[]>([]);
  useEffect(() => {
    keeping.current = keep;
    joining.current = join;
    shows.current = state.status === 'ready';
  });

  useEffect(() => {
    if (!when) return;
    const controller = new AbortController();
    const { signal } = controller;
    const asked = memoryLogin();
    const before = changes.current;
    const settle = (now: T) =>
      setHeld((current) => {
        const mine =
          current.from === read && current.kept === undefined && current.state.status === 'ready';
        const value = mine && joining.current ? joining.current(current.state.value, now) : now;
        return { from: read, state: { status: 'ready', value } };
      });
    /** What this page read itself stays when a read behind it fails. */
    const staysQuiet = ({ state: shows, kept }: Held<T>) =>
      ask.quiet && kept === undefined && shows.status === 'ready' && !shows.failed;
    const fail = (refusal: AccountRefusal) => {
      const kept = keeping.current;
      const leaves = gone.has(refusal.status) || (kept !== 'never' && kept.dropOnFailure);
      if (leaves) forget(kept);
      setHeld((current) => {
        const mine = current.from === read && current.state.status === 'ready' ? current : null;
        if (mine && staysQuiet(mine)) return mine;
        if (!mine || leaves || (typeof mine.kept === 'number' && mine.kept !== memoryLogin())) {
          return { from: read, state: { status: 'unavailable', refusal } };
        }
        return { ...mine, state: { ...mine.state, failed: true, retrying: undefined } };
      });
    };
    const onFailure = () => {
      setUnanswered(true);
      waiting.current.splice(0).forEach((give) => give(null));
      const kept = keeping.current;
      if (kept === 'never' || !kept.dropOnFailure) return;
      forget(kept);
      setHeld((current) =>
        current.from === read && staysQuiet(current) ? current : { from: read, state: loading },
      );
    };
    readUntilReached(read, { signal, onFailure }).then(
      (answer) => {
        if (signal.aborted) return;
        if (answer.ok && changes.current !== before) {
          setAsk((current) => ({ ...current, attempt: current.attempt + 1 }));
          return;
        }
        if (answer.ok) remember(keeping.current, answer.data, asked);
        afterSkeleton(() => {
          if (signal.aborted) return;
          setUnanswered(false);
          if (answer.ok) drawAroundBox(() => settle(answer.data));
          else if (!onRefused?.(answer)) fail(answer);
        });
      },
      // Only leaving the page ends it without an answer.
      () => undefined,
    );
    return () => controller.abort();
  }, [ask, onRefused, read, when]);

  // Whoever waits for this page's own value gets it, or null when it cannot be read. With the drawing itself: after it,
  // one who asked as soon as a failure was drawn would get that failure and not the read they started.
  const retrying = state.status === 'ready' && state.retrying === true;
  useLayoutEffect(() => {
    if (state.status === 'loading' || retrying || (unchecked && !failed)) return;
    const value = state.status === 'ready' && !failed ? state.value : null;
    waiting.current.splice(0).forEach((give) => give(value));
  }, [state, unchecked, failed, retrying]);
  useEffect(() => () => waiting.current.splice(0).forEach((give) => give(null)), []);

  // Whether a failure stands over the value as it is drawn now: a save asks when it is answered, and the failure may have
  // come after it went out.
  const failing = useRef(false);
  useLayoutEffect(() => {
    failing.current = failed;
  });

  /**
   * Reads again. A last value under a failure stays with it until this read succeeds. One read meanwhile stays too:
   * whoever asks may have started from the failure before it.
   */
  const retry = useCallback(() => {
    setHeld((current) => {
      if (current.from !== read || current.state.status !== 'ready')
        return { from: read, state: loading };
      return current.state.failed
        ? { ...current, state: { ...current.state, retrying: true } }
        : current;
    });
    setAsk(({ attempt }) => ({ attempt: attempt + 1, quiet: false }));
  }, [read]);

  /** Reads again behind what the page shows, which stays when that fails. */
  const readAgain = useCallback(
    () => setAsk(({ attempt }) => ({ attempt: attempt + 1, quiet: true })),
    [],
  );

  const put = useCallback(
    (next: (value: T) => T) =>
      setHeld((current) =>
        current.from === read && current.state.status === 'ready'
          ? { ...current, state: { ...current.state, value: next(current.state.value) } }
          : current,
      ),
    [read],
  );

  /**
   * Puts what an action answered into the value on the page, unless another read has taken its place, and into what the
   * tab keeps, also after the page was left. `kept` is for a page that shows more than the next one starts with. Under a
   * failure the page is read again behind it: the failure leaves when that succeeds.
   */
  const change = useCallback(
    (next: (value: T) => T, kept = next) => {
      if (shows.current) changes.current += 1;
      amend(keep, kept, login);
      put(next);
      if (failing.current) readAgain();
    },
    [keep, login, put, readAgain],
  );

  /**
   * The value this page read itself, for what goes on from it (the next page): what is shown, or what comes when that is
   * still `unchecked`. A last value under a failure is read again first; null when that fails too.
   */
  const latest = useCallback((): Promise<T | null> => {
    if (state.status === 'ready' && !unchecked && !failed) return Promise.resolve(state.value);
    if (failed && !retrying) retry();
    return new Promise((give) => void waiting.current.push(give));
  }, [state, unchecked, failed, retrying, retry]);

  return { state, stale, unchecked, unanswered, retry, readAgain, change, extend: put, latest };
}

/** The same phase of a read with the value a screen draws. */
export function readAs<From, To>(state: LoadState<From>, draw: (value: From) => To): LoadState<To> {
  return state.status === 'ready' ? { ...state, value: draw(state.value) } : state;
}

/** readAs for one record's page: a record the service does not find (gone, or another member's) reads as missing. */
export function readRecordAs<From, To>(
  state: PageRead<From>,
  draw: (value: From) => To,
): LoadState<To> | { readonly status: 'missing' } {
  if (state.status === 'unavailable' && state.refusal?.status === 404) return { status: 'missing' };
  return readAs(state, draw);
}
