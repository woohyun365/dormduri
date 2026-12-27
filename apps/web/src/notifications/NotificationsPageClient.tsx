'use client';

import type { ReceivedNotification } from '@repo/notifications-contract';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import {
  notificationCopy,
  notificationKindLines,
  NotificationsScreen,
  toNotificationRow,
  type InboxAnnouncement,
  type InboxTab,
  type MarkAllState,
} from '@/screens/notifications';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs } from '@/hooks/usePageRead';
import { useLastCount } from '@/hooks/useUnreadNotifications';
import { useSendAway } from '@/hooks/useSendAway';
import { GatedPage } from '@/components/GatedPage';
import { notificationsApi } from './api/notificationsApi';
import { useInboxList } from './hooks/useInboxList';
import { useNotificationFeed } from './hooks/useNotificationFeed';

const PATH = servicePaths.notifications;

// The inbox's controller (/notifications). The lists come from the service first; the feed only adds what arrives and
// says when to read again, so the page works the same without a websocket. A row reads as read from the press, before
// the service answers, and goes back and says so when it could not.
export default function NotificationsPageClient() {
  const page = useSignedInPage(useAuthSession(), { path: PATH });
  const sendToLogin = useSendAway(PATH);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // An answer that comes after the member left (a row opens its page) does not pull them out of the next page.
  const sendAway = useCallback(
    (refusal: AccountRefusal) => !here.current || sendToLogin(refusal),
    [sendToLogin],
  );
  const feed = useNotificationFeed(page.signedIn);
  const unreadCount = useLastCount(feed);
  const [unreadOpened, setUnreadOpened] = useState(false);
  const all = useInboxList('ALL', { when: page.signedIn, onRefused: sendAway });
  const unread = useInboxList('UNREAD', {
    when: page.signedIn && unreadOpened,
    onRefused: sendAway,
  });
  const [readHere, setReadHere] = useState<ReadonlySet<string>>(new Set());
  const [readFailed, setReadFailed] = useState<string>();
  const [markAll, setMarkAll] = useState<MarkAllState>('idle');
  const [announcement, setAnnouncement] = useState<InboxAnnouncement>();

  const arrive = useEffectEvent((arrived: ReceivedNotification) => {
    all.add(arrived);
    unread.add(arrived);
    setAnnouncement({
      id: arrived.id,
      text: notificationCopy.arrived(notificationKindLines[arrived.kind]),
    });
  });
  const readAgain = useEffectEvent(() => {
    void all.refresh();
    void unread.refresh();
  });
  useEffect(() => {
    if (!feed) return;
    const stops = [feed.onArrival(arrive), feed.onStale(readAgain)];
    return () => stops.forEach((stop) => stop());
  }, [feed]);

  async function handleRead(id: string) {
    setReadFailed(undefined);
    setReadHere((current) => new Set(current).add(id));
    const answer = await notificationsApi.markRead(id).catch(() => null);
    // One already deleted has nothing left to mark.
    if (answer?.ok || answer?.status === 404) {
      if (answer.ok) {
        // The row usually leads to another page: the next visit starts with it read.
        all.markRead(id, answer.data.readAt);
        unread.markRead(id, answer.data.readAt);
      }
      return feed?.refreshCount();
    }
    setReadHere((current) => new Set([...current].filter((read) => read !== id)));
    if (!answer || !sendAway(answer)) setReadFailed(id);
  }

  async function handleMarkAll() {
    setMarkAll('pending');
    setReadFailed(undefined);
    const answer = await notificationsApi.markAllRead().catch(() => null);
    if (answer?.ok) {
      setMarkAll('idle');
      setAnnouncement({ id: answer.data.readAt, text: notificationCopy.marked });
      feed?.refreshCount();
      all.markAllRead(answer.data.readAt);
      unread.markAllRead(answer.data.readAt);
      await Promise.all([all.refresh(), unread.refresh()]);
    } else if (!answer || !sendAway(answer)) setMarkAll('failed');
  }

  function handleTab(tab: InboxTab) {
    if (tab !== 'unread') return;
    if (unreadOpened) void unread.refresh();
    setUnreadOpened(true);
  }

  const draw = ({ state, more, loadMore, retry }: typeof all) => ({
    read: readAs(state, ({ items, pageInfo }) => ({
      rows: items.map((item) => {
        const row = toNotificationRow(item, new Date());
        return readHere.has(row.id) ? { ...row, unread: false } : row;
      }),
      hasMore: pageInfo.nextCursor !== null,
    })),
    more,
    onMore: () => void loadMore(),
    onRetry: retry,
  });

  return (
    <GatedPage page={page}>
      <NotificationsScreen
        all={draw(all)}
        unread={draw(unread)}
        unreadCount={unreadCount}
        readFailed={readFailed}
        markAll={markAll}
        announcement={announcement}
        onMarkAll={() => void handleMarkAll()}
        onRead={(id) => void handleRead(id)}
        onTab={handleTab}
      />
    </GatedPage>
  );
}
