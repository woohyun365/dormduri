'use client';

import { useState } from 'react';
import { authApi } from '@/auth/api';
import type { RestrictedBar } from '@/screens/ui/nav';
import { leaveForLanding } from './leavePage';
import type { useAuthSession } from './useAuthSession';

type AuthSession = ReturnType<typeof useAuthSession>;

/** The restriction a page draws: the check's answer or, until it answers, what the last one told. */
export function shownRestriction({
  restriction,
  lastRestriction,
}: Pick<AuthSession, 'restriction' | 'lastRestriction'>) {
  return restriction ?? lastRestriction;
}

// The bar of a page only a suspended or banned member opens (AU-R164): the logout alone, as every other way of the bar
// leads to a page the service refuses. Logging out cuts a session check still running, as on the arrival screen, and a
// logout that failed starts that check again, as the page still waits for it.
export function useLogoutBar({
  status,
  cancel,
  retry,
}: Pick<AuthSession, 'status' | 'cancel' | 'retry'>): RestrictedBar {
  const [logout, setLogout] = useState<RestrictedBar['logout']>('idle');

  async function handleLogout() {
    setLogout('pending');
    cancel();
    const loggedOut = await authApi.logout().then(
      ({ success }) => success,
      () => false,
    );
    if (loggedOut) {
      leaveForLanding();
      return;
    }
    setLogout('failed');
    if (status === 'loading') retry();
  }

  return { logout, onLogout: () => void (logout === 'pending' ? undefined : handleLogout()) };
}

// What a page every member opens draws in its bar for a suspended or banned member. None for anyone else, so the page
// keeps its usual bar. Until the check answers, what the last one said or the mark it left picks the bar.
export function useRestrictedBar(session: AuthSession): RestrictedBar | undefined {
  const bar = useLogoutBar(session);
  return shownRestriction(session) || session.expectsRestriction ? bar : undefined;
}
