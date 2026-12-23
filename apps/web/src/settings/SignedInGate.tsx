'use client';

import type { ReactNode } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { UnreadCountContext } from '@/screens/ui/nav';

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
