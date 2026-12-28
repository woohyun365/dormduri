'use client';

import { usePathname } from 'next/navigation';
import { NotificationWindowScreen } from '@/screens/notifications';
import { useInbox } from './hooks/useInbox';

// The window under the bell. It comes with the first press (NotificationFeedProvider) and stands only on a page of a
// signed-in member, so it asks no session of its own. Its rows are the inbox's first page, which the tab keeps for both.
export function NotificationWindow({ onClose }: { onClose: () => void }) {
  const { all, state, onRead, onMarkAll } = useInbox(usePathname(), { signedIn: true });
  return (
    <NotificationWindowScreen
      list={all}
      {...state}
      onRead={onRead}
      onMarkAll={onMarkAll}
      onClose={onClose}
    />
  );
}
