'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useArrivalNotices } from '@/notices/useArrivalNotices';
import { ArrivalScreen } from '@/screens/account';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';

// The arrival page's controller (/account). The signed-in page gate decides the screen (useSignedInPage): signed in,
// the arrival screen with the revision line the route read; not signed in, the login screen that comes back here
// afterwards; waiting for reconsent, the reconsent screen; a check that failed, the recovery screen, whose '다시 확인'
// checks the session again and never logs out. The service notices stand under the bar and open a window over the screen.
export default function AccountArrivalPageClient({
  revisionNotices = [],
}: {
  revisionNotices?: readonly LegalRevisionNotice[];
}) {
  const page = useSignedInPage(useAuthSession(), { path: AUTH_ARRIVAL_PATH });
  const notices = useArrivalNotices(page.signedIn);
  const unreadCount = useUnreadNotifications(page.signedIn);

  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return (
    <ArrivalScreen
      revisionNotices={revisionNotices}
      unreadCount={unreadCount}
      topNotice={notices.topNotice}
      overlay={notices.overlay}
    />
  );
}
