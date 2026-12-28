// Asking again behind the page while the connection is slow or gone (#1605, docs/architecture/decisions/fe.md
// fe.state.quiet-retry). What the page shows stays: an attempt that did not reach the service is made again after a wait that
// grows, at once when the browser is online again, the member comes back to the tab or presses '다시 시도'. The waits are
// spread, so members whose connections broke together do not come back together. Only for what may be asked twice: a request
// that changes something is never made again by itself.
//
// While such a wait goes on, the one notice of the page (./ConnectionNotice.tsx) says so.

const WAITS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
/** A `Retry-After` that is no limit of ours is meant for crawlers too (an hour while the service is closed). */
const LONGEST_ASKED_WAIT_MS = 60_000;

/** An attempt that did not reach the service. */
export class NotConnected extends Error {
  /** `limited`: the service refused it as one too many, so not even a press asks before `seconds` are over. */
  constructor(readonly asked: { readonly seconds?: number; readonly limited?: boolean } = {}) {
    super('not connected');
  }
}

type Loop = {
  /** Since when the member waits for what it asks; null while it has not failed. */
  since: number | null;
  /** Asks at once, or right after the attempt on its way failed. */
  wake: () => void;
  /** The end of the attempt that runs or was just woken; at once while the service's own limit holds it back. */
  ended: () => Promise<void>;
};

const loops = new Set<Loop>();
const listeners = new Set<() => void>();
let earliest: number | null = null;

/** Since when the page waits for a connection, or null. */
export const troubleSince = (): number | null => earliest;
export function onTrouble(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function tell(): void {
  const next = [...loops].reduce<number | null>(
    (first, { since }) => (since === null || (first !== null && first <= since) ? first : since),
    null,
  );
  if (next === earliest) return;
  earliest = next;
  listeners.forEach((listener) => listener());
}

const wakeAll = () => loops.forEach((loop) => loop.wake());

/** Asks again now ('다시 시도'); done when what it asked is answered or failed. */
export async function askNow(): Promise<void> {
  wakeAll();
  await Promise.all([...loops].map((loop) => loop.ended()));
}

// A tab nobody looks at rests, and what it waited meanwhile was no wait of the member's.
function comeBack(): void {
  if (isHidden()) return;
  loops.forEach((loop) => {
    if (loop.since !== null) loop.since = Date.now();
  });
  tell();
  wakeAll();
}

// Outside a browser there is no tab to come back to.
const inBrowser = typeof document !== 'undefined';
const isHidden = () => inBrowser && document.visibilityState === 'hidden';

function join(loop: Loop): void {
  if (loops.size === 0 && inBrowser) {
    window.addEventListener('online', wakeAll);
    document.addEventListener('visibilitychange', comeBack);
  }
  loops.add(loop);
  tell();
}

function leave(loop: Loop): void {
  loops.delete(loop);
  tell();
  if (loops.size > 0 || !inBrowser) return;
  window.removeEventListener('online', wakeAll);
  document.removeEventListener('visibilitychange', comeBack);
}

/**
 * Runs `attempt` until it gives an answer; whatever it throws is an attempt that failed. Rejects only once `signal` is
 * aborted, and then at once: the attempt itself is cut by whoever holds its own signal.
 */
export async function untilConnected<T>(
  attempt: () => Promise<T>,
  {
    signal,
    waitsFromStart = false,
    onFailure,
  }: {
    signal: AbortSignal;
    /** The member waits from the first attempt on (the session check), not only once one failed. */
    waitsFromStart?: boolean;
    onFailure?: (error: unknown) => void;
  },
): Promise<T> {
  signal.throwIfAborted();
  let woken = false;
  let rouse = () => {};
  let held = false;
  const waiting = new Set<() => void>();
  const attemptEnded = () => {
    waiting.forEach((go) => go());
    waiting.clear();
  };
  const loop: Loop = {
    since: waitsFromStart ? Date.now() : null,
    wake: () => {
      woken = true;
      rouse();
    },
    ended: () => (held ? Promise.resolve() : new Promise((go) => void waiting.add(go))),
  };
  let cut = () => {};
  const aborted = new Promise<never>((_, reject) => {
    cut = () => reject(signal.reason);
  });
  aborted.catch(() => undefined);
  signal.addEventListener('abort', cut, { once: true });
  join(loop);
  try {
    for (let failures = 0; ; failures += 1) {
      woken = false;
      try {
        return await Promise.race([attempt(), aborted]);
      } catch (error) {
        signal.throwIfAborted();
        loop.since ??= Date.now();
        tell();
        attemptEnded();
        onFailure?.(error);
        // What failed may have been the last anyone waited for.
        signal.throwIfAborted();
        if (woken) failures = -1;
        await Promise.race([rest(error, failures), aborted]);
        if (woken) failures = -1;
      }
    }
  } finally {
    signal.removeEventListener('abort', cut);
    attemptEnded();
    leave(loop);
    // The connection is there again for the others too.
    if (loop.since !== null && !signal.aborted) wakeAll();
  }

  async function rest(error: unknown, failures: number): Promise<void> {
    const { seconds, limited = false } = error instanceof NotConnected ? error.asked : {};
    const grown = WAITS_MS[Math.min(Math.max(failures, 0), WAITS_MS.length - 1)]!;
    const spread = grown * (0.5 + Math.random() / 2);
    if (limited) {
      const asked = seconds === undefined ? WAITS_MS[WAITS_MS.length - 1]! : seconds * 1_000;
      held = true;
      await sleep(asked + spread, false);
      held = false;
    } else if (!woken) {
      const asked = Math.min((seconds ?? 0) * 1_000, LONGEST_ASKED_WAIT_MS);
      await sleep(Math.max(asked, spread), true);
    }
    // Hidden meanwhile: the member's coming back wakes it.
    if (isHidden()) await sleep(null, true);
  }

  function sleep(ms: number | null, wakeable: boolean): Promise<void> {
    return new Promise((resolve) => {
      const timer = ms === null ? undefined : setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        rouse = () => {};
        resolve();
      }
      signal.addEventListener('abort', done, { once: true });
      if (wakeable) rouse = done;
    });
  }
}
