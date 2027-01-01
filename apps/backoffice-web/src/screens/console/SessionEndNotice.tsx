'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { OPERATOR_SESSION_IDLE_MINUTES, OPERATOR_SESSION_MAX_HOURS } from '@repo/shared/backoffice';
import { SESSION_ACTIVITY_EVENT, SESSION_CLOSED_EVENT } from '@/client/bff-client';
import {
  leaveShell,
  showSessionEnd,
  shownSessionEnd,
  useSessionEnd,
  type SessionEnd,
} from '@/client/session-end';
import { Notice } from '@/ui/Notice';

/** The idle limit (OA-R3) the API enforces; here it only restarts the on-screen countdown. */
export const IDLE_TIMEOUT_MS = OPERATOR_SESSION_IDLE_MINUTES * 60 * 1000;

/** Browser timers stand still while the computer sleeps, so the countdown looks at the clock this often. */
export const CLOCK_CHECK_MS = 10_000;

// The idle and closed notices are the login page's notice for the same `ended` value without its last sentence, which
// the link stands for. The `absolute` notice names its own limit; the login page's `expired` notice names both limits.
const NOTICES = {
  idle: {
    text: `${OPERATOR_SESSION_IDLE_MINUTES}분 동안 활동이 없어 접속이 끝났습니다.`,
    ended: 'idle',
  },
  absolute: {
    text: `로그인한 지 ${OPERATOR_SESSION_MAX_HOURS}시간이 지나 접속이 끝났습니다.`,
    ended: 'expired',
  },
  closed: {
    text: '이 접속은 끝났습니다. 다른 창에서 로그아웃했거나 역할·계정 상태가 바뀌었을 수 있습니다.',
    ended: 'closed',
  },
} as const satisfies Record<SessionEnd, { text: string; ended: string }>;

/**
 * The console shell's one place for an ended session (README §4).
 *
 * Idle notice (OA-R3): the screen never asks the API whether the session still lives,
 * because every API request moves the last activity and a poll would keep an idle session open.
 * It counts down from the server's last answer instead, and starts over after a BFF call that
 * reached the API or a navigation (the next page reads the session on the server). Activity also
 * clears a notice shown too early, and so does a page read again on the server while the session
 * lives. The absolute limit does not move. The clock decides, not the timer (`CLOCK_CHECK_MS`).
 *
 * Closed notice: a BFF call that finds the session gone (`SESSION_CLOSED_EVENT`) shows it and stops
 * both countdowns, and later activity does not clear it. The page and what the operator typed stay.
 *
 * The end shown is kept in `session-end.ts`: a screen with opened retained data takes it away and opens nothing while a
 * notice is up (README §11).
 */
export function SessionEndNotice({
  idleRemainingMs,
  absoluteRemainingMs,
}: {
  readonly idleRemainingMs: number;
  readonly absoluteRemainingMs: number;
}) {
  const ended = useSessionEnd();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const firstNavigation = useRef(true);

  useEffect(() => {
    const start = Date.now();
    const absoluteDeadline = start + absoluteRemainingMs;
    let idleDeadline = start + idleRemainingMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (shownSessionEnd() === 'closed') return;
      const deadline = Math.min(idleDeadline, absoluteDeadline);
      const wait = Math.min(Math.max(0, deadline - Date.now()), CLOCK_CHECK_MS);
      timer = setTimeout(() => {
        if (Date.now() < deadline) schedule();
        else showSessionEnd(idleDeadline <= absoluteDeadline ? 'idle' : 'absolute');
      }, wait);
    };
    const onActivity = () => {
      // Activity does not make the 8 hours longer: an answer that comes after them leaves the notice up.
      if (shownSessionEnd() === 'closed' || Date.now() >= absoluteDeadline) return;
      idleDeadline = Date.now() + IDLE_TIMEOUT_MS;
      showSessionEnd(null);
      schedule();
    };
    const onClosed = () => {
      clearTimeout(timer);
      showSessionEnd('closed');
    };
    // The server read the page again: what is left of the session is new.
    if (shownSessionEnd() !== 'closed' && Math.min(idleRemainingMs, absoluteRemainingMs) > 0)
      showSessionEnd(null);
    schedule();
    window.addEventListener(SESSION_ACTIVITY_EVENT, onActivity);
    window.addEventListener(SESSION_CLOSED_EVENT, onClosed);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(SESSION_ACTIVITY_EVENT, onActivity);
      window.removeEventListener(SESSION_CLOSED_EVENT, onClosed);
    };
  }, [idleRemainingMs, absoluteRemainingMs]);

  // Every way out of the console takes the shell away, so what must not come back ends here too.
  useEffect(() => leaveShell, []);

  useEffect(() => {
    if (firstNavigation.current) {
      firstNavigation.current = false;
      return;
    }
    window.dispatchEvent(new Event(SESSION_ACTIVITY_EVENT));
  }, [pathname, search]);

  if (!ended) {
    return null;
  }
  const notice = NOTICES[ended];
  // Every ended session reads as a warning (yellow); red is for failure results (design guide ④).
  return (
    <Notice tone="warning" role="alert">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {notice.text}
        <Link
          href={`/login?ended=${notice.ended}`}
          prefetch={false}
          className="font-semibold underline focus-ring"
        >
          다시 로그인
        </Link>
      </span>
    </Notice>
  );
}
