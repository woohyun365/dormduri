'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { shownRestriction, useLogoutBar, type useAuthSession } from '@/auth/hooks';
import { useAfterSkeleton } from '@/hooks/useAfterSkeleton';
import { isReconsentRefusal, isSignedOutRefusal } from '@/screens/account';
import { AUTH_ARRIVAL_PATH, loginPathFor } from '@/screens/auth';

// The gate of the restricted member's own two pages, beside the signed-in page's gate: a member who is not suspended or
// banned (any more) goes to the arrival screen, also when a refusal tells so by asking for the reconsent, which waits
// behind the restriction. A refused read goes to the login only when the session ended; the restriction itself is why the
// page is open, so any other refusal is the page's own failure. `restriction` is what the page draws: none until a check
// told it.
export function useRestrictedOnly(session: ReturnType<typeof useAuthSession>, path: string) {
  const { replace } = useRouter();
  const bar = useLogoutBar(session);
  const restriction = useAfterSkeleton(shownRestriction(session));
  const leaving = session.status === 'authenticated' && !session.restriction;

  useEffect(() => {
    if (leaving) replace(AUTH_ARRIVAL_PATH);
  }, [leaving, replace]);

  const refused = useCallback(
    (refusal: AccountRefusal) => {
      if (isSignedOutRefusal(refusal)) replace(loginPathFor(path) as Route);
      else if (isReconsentRefusal(refusal)) replace(AUTH_ARRIVAL_PATH);
      else return false;
      return true;
    },
    [replace, path],
  );

  return { bar, restriction, leaving, refused };
}
