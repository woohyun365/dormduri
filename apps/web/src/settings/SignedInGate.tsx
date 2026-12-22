'use client';

import type { ReactNode } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/notifications/hooks/useNotificationFeed';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';
import { UnreadCountContext } from '@/screens/ui/nav';

/** What the signed-in page gate decided: the page, the recovery screen, or nothing while the member is sent away. */
export function GatedPage({
  page,
  children,
}: {
  page: ReturnType<typeof useSignedInPage>;
  children: ReactNode;
}) {
  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return children;
}

/** The gate alone, for a signed-in page the server draws; the bar's unread count reaches it through the context. */
export default function SignedInGate({ path, children }: { path: string; children: ReactNode }) {
  const page = useSignedInPage(useAuthSession(), { path });
  const unreadCount = useUnreadNotifications(page.signedIn);
  return (
    <GatedPage page={page}>
      <UnreadCountContext value={unreadCount}>{children}</UnreadCountContext>
    </GatedPage>
  );
}
