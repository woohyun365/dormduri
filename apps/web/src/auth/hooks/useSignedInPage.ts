'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import {
  isOpenWhileRestricted,
  loginPathFor,
  reconsentPathFor,
  RESTRICTED_PATH,
} from '@/screens/auth';
import { afterWindowReturn } from '@/screens/ui/overlay';
import type { useAuthSession } from './useAuthSession';

type AuthSession = ReturnType<typeof useAuthSession>;

/** What a signed-in page draws: its own screen, or nothing while it sends the member away. */
export type SignedInPageView = 'screen' | 'none';

// The gate of a signed-in page (the arrival screen, the account pages), on the session the page checks. Not signed in:
// the login screen that comes back to `path` afterwards. A suspended or banned member: the restriction's page, unless
// this page is one of the few open to them (AU-R164); they are not asked for a reconsent meanwhile. Signed in while the
// session waits for reconsent: the reconsent
// screen, which comes back here afterwards (AU-R156); only leaving the service stays open then
// (`allowPendingReconsent`). The page shows while the check runs, however long that takes on a poor connection, as Proxy lets
// only a request with the login cookie reach it: only an answer sends the member away. `signedIn` turns true once a check
// said signed in while the page shows: that check renews the 15-minute access cookie (AU-R76), so a page's own reads wait for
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

  const view: SignedInPageView =
    session.status === 'unauthenticated' || sentAway ? 'none' : 'screen';

  return { view, signedIn: view === 'screen' && session.status === 'authenticated' };
}
