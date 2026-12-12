'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { authApi } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import { ArrivalScreen, type LogoutState } from '@/screens/account';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';
import { leaveForLanding } from './leaveForLanding';

type SettledSession = 'authenticated' | 'unavailable';

const LOGIN_TO_ARRIVAL = `/login?${new URLSearchParams({ next: AUTH_ARRIVAL_PATH })}` as Route;

// The arrival page's controller (/account). The session decides the screen: signed in, the arrival
// screen; not signed in, the login screen that comes back here afterwards; a check that failed, the recovery
// screen, whose '다시 확인' checks the session again and never logs out. While a check runs again the
// last screen stays, so the recovery screen does not flash the arrival screen; the first check shows the arrival
// screen, as Proxy lets only a request with the login cookie reach this page. Logging out calls the BFF through
// the auth client (it answers JSON and clears the cookies) and then leaves for the landing page with a full load;
// a failure, an HTTP error included, stays here and says so. Logging out cuts a session check still running, whose
// late answer could set the cookies again.
export default function AccountArrivalPageClient() {
  const router = useRouter();
  const session = useAuthSession();
  const [settled, setSettled] = useState<SettledSession | null>(null);
  const [logout, setLogout] = useState<LogoutState>('idle');
  const [retried, setRetried] = useState(false);

  if (
    (session.status === 'authenticated' || session.status === 'unavailable') &&
    settled !== session.status
  ) {
    setSettled(session.status);
  }

  useEffect(() => {
    if (session.status === 'unauthenticated') router.replace(LOGIN_TO_ARRIVAL);
  }, [router, session.status]);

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

  function handleRetry() {
    setRetried(true);
    session.retry();
  }

  const shown = session.status === 'loading' ? settled : session.status;
  if (shown === 'unauthenticated') return null;
  if (shown === 'unavailable') {
    return (
      <SessionRecoveryScreen
        check={session.status === 'loading' ? 'running' : retried ? 'failed-again' : 'idle'}
        onRetry={handleRetry}
      />
    );
  }
  return <ArrivalScreen logout={logout} onLogout={() => void handleLogout()} />;
}
