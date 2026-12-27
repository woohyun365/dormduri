'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  isOpenWhileRestricted,
  loginPathFor,
  reconsentPathFor,
  RESTRICTED_PATH,
} from '@/screens/auth';
import { afterWindowReturn } from '@/screens/ui/overlay';
import type { useAuthSession } from './useAuthSession';

type AuthSession = ReturnType<typeof useAuthSession>;

/** What a signed-in page draws: its own screen, the recovery screen, or nothing while it sends the member away. */
export type SignedInPageView = 'screen' | 'recovery' | 'none';
/** The recovery screen's '다시 확인': `running` while it checks again, `failed-again` when that check failed too. */
export type SignedInRecoveryCheck = 'idle' | 'running' | 'failed-again';

// The gate of a signed-in page (the arrival screen, the account pages), on the session the page checks. Not signed in:
// the login screen that comes back to `path` afterwards. A suspended or banned member: the restriction's page, unless
// this page is one of the few open to them (AU-R164); they are not asked for a reconsent meanwhile. Signed in while the
// session waits for reconsent: the reconsent
// screen, which comes back here afterwards (AU-R156); only leaving the service stays open then
// (`allowPendingReconsent`). A check that failed: the recovery screen, whose '다시 확인' checks again and never logs
// out. While a check runs again the last screen stays, so the recovery screen does not flash the page; the first check
// shows the page, as Proxy lets only a request with the login cookie reach it. `signedIn` turns true once a check said
// signed in while the page shows: that check renews the 15-minute access cookie (AU-R76), so a page's own reads wait for
// it instead of racing it, and stop when the gate sends the member away. A page drawn at another page's address names the
// address to come back to with `comeBackTo`, asked when the member leaves; it does not change which page this is.
// A list or a window open on the page closes as the page goes, and the member is sent away only after its history entry
// went (`afterWindowReturn`).
export function useSignedInPage(
  session: AuthSession,
  {
    path,
    allowPendingReconsent = false,
    comeBackTo,
  }: {
    path: string;
    allowPendingReconsent?: boolean;
    comeBackTo?: (path: string) => string;
  },
) {
  const router = useRouter();
  const [settled, setSettled] = useState<'authenticated' | 'unavailable' | null>(null);
  const [retried, setRetried] = useState(false);

  if (
    (session.status === 'authenticated' || session.status === 'unavailable') &&
    settled !== session.status
  ) {
    setSettled(session.status);
  }

  const restricted = session.restriction !== undefined;
  const toRestricted = restricted && !isOpenWhileRestricted(path);
  const toReconsent =
    session.status === 'authenticated' &&
    session.reconsentRequired &&
    !allowPendingReconsent &&
    !restricted;
  const sentAway = toRestricted || toReconsent;

  useEffect(() => {
    const back = comeBackTo?.(path) ?? path;
    const to =
      session.status === 'unauthenticated'
        ? loginPathFor(back)
        : toRestricted
          ? RESTRICTED_PATH
          : toReconsent
            ? reconsentPathFor(back)
            : null;
    if (to !== null) return afterWindowReturn(() => router.replace(to as Route));
  }, [router, session.status, toRestricted, toReconsent, path, comeBackTo]);

  const shown = session.status === 'loading' ? settled : session.status;
  const view: SignedInPageView =
    shown === 'unauthenticated' || sentAway
      ? 'none'
      : shown === 'unavailable'
        ? 'recovery'
        : 'screen';
  const signedIn = view === 'screen' && settled === 'authenticated';
  const recovery: SignedInRecoveryCheck =
    session.status === 'loading' ? 'running' : retried ? 'failed-again' : 'idle';

  function retry() {
    setRetried(true);
    session.retry();
  }

  return { view, signedIn, recovery, retry };
}
