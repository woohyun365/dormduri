import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { BackofficeSupportTicketStateResponse } from '@repo/shared/backoffice';
import { postBff, type BffResult } from '@/client/bff-client';
import { useSessionEnd } from '@/client/session-end';
import { isNewer, type TicketDetail } from './ticket-view';

const CHECK_EVERY_MS = 10_000;
const LONGEST_WAIT_MS = 60_000;
/** One failure may be a passing one; from here the operator is told. */
const TELL_AFTER_FAILURES = 2;

type Refusal = Extract<BffResult<unknown>, { ok: false }>['code'];
/** Asking again gives the same answer: the session or the right to read is gone, or the API has no such route yet. */
const FINAL: ReadonlySet<Refusal> = new Set<Refusal>([
  'session_required',
  'session_expired',
  'permission_denied',
  'recovery_scope',
  'not_found',
]);

/**
 * Asks every ten seconds whether an open inquiry moved, and reads it once when it did (README §10). It asks only while
 * the tab is seen and the session lives, and neither request counts as activity (operator-access.md OA-R3). What comes
 * back after the watch paused or ended is dropped.
 */
export function useTicketWatch({
  ticketId,
  shownAt,
  paused,
  onNewer,
}: {
  readonly ticketId: string;
  /** `statusChangedAt` of what the screen shows. */
  readonly shownAt: string;
  readonly paused: boolean;
  readonly onNewer: (detail: TicketDetail) => void;
}) {
  const ended = useSessionEnd() !== null;
  const [stopped, setStopped] = useState(false);
  const [failures, setFailures] = useState(0);
  // The wait after a failure outlives a pause.
  const failed = useRef(0);

  const moved = useEffectEvent((state: BackofficeSupportTicketStateResponse) =>
    isNewer(state.statusChangedAt, shownAt),
  );
  const take = useEffectEvent(onNewer);

  const resting = paused || ended || stopped;
  useEffect(() => {
    if (resting) return;
    let over = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = () => document.visibilityState === 'visible';

    function count(failuresInARow: number) {
      failed.current = failuresInARow;
      setFailures(failuresInARow);
    }
    function plan() {
      clearTimeout(timer);
      if (seen()) {
        const wait = Math.min(CHECK_EVERY_MS * 2 ** failed.current, LONGEST_WAIT_MS);
        timer = setTimeout(() => void ask(), wait);
      }
    }
    /** True when the answer can be used; otherwise the failure is counted. */
    function usable<T>(result: BffResult<T>): result is Extract<BffResult<T>, { ok: true }> {
      if (result.ok) return true;
      if (FINAL.has(result.code)) setStopped(true);
      else count(failed.current + 1);
      return false;
    }
    async function check() {
      const path = `/api/support/tickets/${ticketId}` as const;
      const state = await postBff<BackofficeSupportTicketStateResponse>(`${path}/state`);
      if (over || !usable(state)) return;
      // The read is a recorded view: a tab nobody looks at waits with it.
      if (moved(state.data) && seen()) {
        const latest = await postBff<TicketDetail>(`${path}/latest`);
        if (over || !usable(latest)) return;
        take(latest.data);
      }
      count(0);
    }
    async function ask() {
      if (asking) return;
      asking = true;
      clearTimeout(timer);
      await check();
      asking = false;
      if (!over) plan();
    }
    function wake() {
      if (seen()) void ask();
      else clearTimeout(timer);
    }

    plan();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [ticketId, resting]);

  return {
    /** New messages may be missing on the screen. The end of the session has its own notice. */
    failing: !ended && (stopped || failures >= TELL_AFTER_FAILURES),
    /** The operator could read the inquiry, so asking works again. */
    restart: () => {
      failed.current = 0;
      setFailures(0);
      setStopped(false);
    },
  };
}
