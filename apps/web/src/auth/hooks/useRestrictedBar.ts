'use client';

import { useState } from 'react';
import { authApi } from '@/auth/api';
import type { RestrictedBar } from '@/screens/ui/nav';
import { leaveForLanding } from './leavePage';
import type { useAuthSession } from './useAuthSession';

// What a page draws in its bar for a suspended or banned member (AU-R164): the logout alone, as every other way of the
// bar leads to a page the service refuses. None for anyone else, so the page keeps its usual bar. Logging out cuts a
// session check still running, as on the arrival screen.
export function useRestrictedBar(
  session: Pick<ReturnType<typeof useAuthSession>, 'restriction' | 'cancel'>,
): RestrictedBar | undefined {
  const [logout, setLogout] = useState<RestrictedBar['logout']>('idle');

  async function handleLogout() {
    setLogout('pending');
    session.cancel();
    const loggedOut = await authApi.logout().then(
      ({ success }) => success,
      () => false,
    );
    if (loggedOut) leaveForLanding();
    else setLogout('failed');
  }

  return session.restriction
    ? { logout, onLogout: () => void (logout === 'pending' ? undefined : handleLogout()) }
    : undefined;
}
