'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import { useState } from 'react';
import { authApi } from '@/auth/api';
import { leaveForLanding, useAuthSession, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useArrivalNotices } from '@/notices/useArrivalNotices';
import { ArrivalScreen, type LogoutState } from '@/screens/account';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';

// The arrival page's controller (/account). The signed-in page gate decides the screen (useSignedInPage): signed in,
// the arrival screen with the revision line the route read; not signed in, the login screen that comes back here
// afterwards; waiting for reconsent, the reconsent screen; a check that failed, the recovery screen, whose '다시 확인'
// checks the session again and never logs out. Logging out calls the BFF through the auth client (it answers JSON and
// clears the cookies) and then leaves for the landing page with a full load; a failure, an HTTP error included, stays
// here and says so. Logging out cuts a session check still running, whose late answer could set the cookies again, and
// the notices' calls that can run one. The unread count's read can run one as well and is not cut: the service ends the
// login whatever renews it meanwhile (AU-R106), so cookies from such a late answer open nothing. The service notices stand under the bar and open a window over the screen.
export default function AccountArrivalPageClient({
  revisionNotices = [],
}: {
  revisionNotices?: readonly LegalRevisionNotice[];
}) {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: AUTH_ARRIVAL_PATH });
  const notices = useArrivalNotices(page.signedIn);
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [logout, setLogout] = useState<LogoutState>('idle');

  async function handleLogout() {
    setLogout('pending');
    session.cancel();
    notices.stopRecord();
    const loggedOut = await authApi.logout().then(
      ({ success }) => success,
      () => false,
    );
    if (loggedOut) leaveForLanding();
    else {
      setLogout('failed');
      notices.allowRecord();
    }
  }

  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return (
    <ArrivalScreen
      logout={logout}
      onLogout={() => void handleLogout()}
      revisionNotices={revisionNotices}
      unreadCount={unreadCount}
      topNotice={notices.topNotice}
      overlay={notices.overlay}
    />
  );
}
