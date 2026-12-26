'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { leaveFor, shownRestriction, useLogoutBar, type useAuthSession } from '@/auth/hooks';
import { useAfterSkeleton } from '@/hooks/useAfterSkeleton';
import { isReconsentRefusal, isSignedOutRefusal } from '@/screens/account';
import { AUTH_ARRIVAL_PATH, loginPathFor, RESTRICTED_PATH } from '@/screens/auth';
import { servicePaths } from '@/screens/ui/model/servicePaths';

const atInbox = () => window.location.pathname === servicePaths.notifications;

/** The address a login or a reconsent comes back to: the one asked for, also where Proxy drew the restriction instead. */
export const restrictedComeBackTo = (path: string) =>
  atInbox() ? servicePaths.notifications : path;

// The gate of the restricted member's own two pages, beside the signed-in page's gate: a member who is not suspended or
// banned (any more) goes to the arrival screen, also when a refusal tells so by asking for the reconsent, which waits
// behind the restriction. A refused read goes to the login only when the session ended; the restriction itself is why the
// page is open, so any other refusal is the page's own failure. `restriction` is what the page draws: none until a check
// told it.
//
// Proxy draws the restriction at the inbox's address too, for a request with the restricted mark (src/proxy.ts). There the
// check moves a restricted member to the restriction's own address and gives anyone else the inbox they asked for, with a
// full load, as the mark is gone by then and the page behind the address is another one. A login that ended comes back to
// the inbox too, as it does without the mark.
export function useRestrictedOnly(session: ReturnType<typeof useAuthSession>, path: string) {
  const { replace } = useRouter();
  const bar = useLogoutBar(session);
  const restriction = useAfterSkeleton(shownRestriction(session));
  const restricted = session.restriction !== undefined;
  const leaving = session.status === 'authenticated' && !restricted;

  useEffect(() => {
    if (leaving && atInbox()) leaveFor(servicePaths.notifications);
    else if (leaving) replace(AUTH_ARRIVAL_PATH);
    else if (restricted && atInbox()) replace(RESTRICTED_PATH);
  }, [leaving, restricted, replace]);

  const refused = useCallback(
    (refusal: AccountRefusal) => {
      if (isSignedOutRefusal(refusal)) replace(loginPathFor(restrictedComeBackTo(path)) as Route);
      else if (isReconsentRefusal(refusal)) replace(AUTH_ARRIVAL_PATH);
      else return false;
      return true;
    },
    [replace, path],
  );

  return { bar, restriction, leaving, refused };
}
