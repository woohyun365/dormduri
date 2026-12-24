'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useRestrictedBar, type useAuthSession } from '@/auth/hooks';
import { isSignedOutRefusal } from '@/screens/account';
import { AUTH_ARRIVAL_PATH, loginPathFor } from '@/screens/auth';
import type { RestrictedBar } from '@/screens/ui/nav';

const NO_LOGOUT: RestrictedBar = { logout: 'idle', onLogout: () => undefined };

// The gate of the restricted member's own two pages, beside the signed-in page's gate: a member who is not suspended or
// banned (any more) goes to the arrival screen. A refused read goes to the login only when the session ended; the
// restriction itself is why the page is open, so any other refusal is the page's own failure.
export function useRestrictedOnly(session: ReturnType<typeof useAuthSession>, path: string) {
  const { replace } = useRouter();
  const bar = useRestrictedBar(session);
  const leaving = session.status === 'authenticated' && !session.restriction;

  useEffect(() => {
    if (leaving) replace(AUTH_ARRIVAL_PATH);
  }, [leaving, replace]);

  const refused = useCallback(
    (refusal: AccountRefusal) => {
      if (!isSignedOutRefusal(refusal)) return false;
      replace(loginPathFor(path) as Route);
      return true;
    },
    [replace, path],
  );

  return { bar: bar ?? NO_LOGOUT, restricted: bar !== undefined, leaving, refused };
}
