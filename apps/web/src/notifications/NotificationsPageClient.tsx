'use client';

import { useState } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { NotificationsScreen, type InboxTab } from '@/screens/notifications';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { GatedPage } from '@/components/GatedPage';
import { useInbox } from './hooks/useInbox';

const PATH = servicePaths.notifications;

// The inbox's controller (/notifications). The unread list is read when its tab is opened, and again each time.
export default function NotificationsPageClient() {
  const page = useSignedInPage(useAuthSession(), { path: PATH });
  const [unreadOpened, setUnreadOpened] = useState(false);
  const { all, unread, unreadAgain, state, onRead, onMarkAll } = useInbox(PATH, {
    signedIn: page.signedIn,
    unreadOpened,
  });

  function handleTab(tab: InboxTab) {
    if (tab !== 'unread') return;
    if (unreadOpened) unreadAgain();
    setUnreadOpened(true);
  }

  return (
    <GatedPage page={page}>
      <NotificationsScreen
        all={all}
        unread={unread}
        {...state}
        onMarkAll={onMarkAll}
        onRead={onRead}
        onTab={handleTab}
      />
    </GatedPage>
  );
}
