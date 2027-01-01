'use client';

import { useState } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { NotificationsScreen, type InboxTab } from '@/screens/notifications';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { GatedPage } from '@/components/GatedPage';
import { usePicking } from '@/hooks/usePicking';
import { useInbox } from './hooks/useInbox';

const PATH = servicePaths.notifications;

// The inbox's controller (/notifications). The unread list is read when its tab is opened, and again each time.
export default function NotificationsPageClient() {
  const page = useSignedInPage(useAuthSession(), { path: PATH });
  const [unreadOpened, setUnreadOpened] = useState(false);
  const [tab, setTab] = useState<InboxTab>('all');
  const { all, unread, unreadAgain, state, onRead, onMarkAll, remove } = useInbox(PATH, {
    signedIn: page.signedIn,
    unreadOpened,
  });

  // The rows of the tab that is open are the ones to pick from.
  const { read } = tab === 'all' ? all : unread;
  const rows = read.status === 'ready' ? read.value.rows : [];
  const picking = usePicking(
    rows.map(({ id }) => id),
    remove,
  );

  function handleTab(tab: InboxTab) {
    setTab(tab);
    // What was picked may not be on the other tab, whose rows may not have been read either.
    picking.onCancel();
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
        tab={tab}
        onTab={handleTab}
        picking={picking}
      />
    </GatedPage>
  );
}
