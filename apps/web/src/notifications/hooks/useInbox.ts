'use client';

import {
  HIDE_NOTIFICATIONS_MAX_IDS,
  type ReceivedNotification,
} from '@repo/notifications-contract';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { AccountRefusal } from '@/auth/api';
import {
  notificationCopy,
  notificationSentence,
  toNotificationRow,
  type InboxAnnouncement,
  type InboxList,
  type MarkAllState,
} from '@/screens/notifications';
import { sayDone } from '@/done/doneNotice';
import { removeInParts } from '@/hooks/removeInParts';
import { readAs } from '@/hooks/usePageRead';
import type { Removal } from '@/hooks/usePicking';
import { useSendAway } from '@/hooks/useSendAway';
import { useLastCount } from '@/hooks/useUnreadNotifications';
import { pickCopy } from '@/screens/ui/model/pickCopy';
import { notificationsApi } from '../api/notificationsApi';
import { useInboxList } from './useInboxList';
import { useNotificationFeed } from './useNotificationFeed';

// The inbox as its page and the window under the bell follow it. The lists come from the service first; the feed only adds
// what arrives and says when to read again, so both work the same without a websocket. A row reads as read from the press,
// before the service answers, and goes back and says so when it could not. `path` is where the member comes back to after a
// login.
export function useInbox(
  path: string,
  { signedIn, unreadOpened = false }: { signedIn: boolean; unreadOpened?: boolean },
) {
  const sendToLogin = useSendAway(path);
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
  const feed = useNotificationFeed(signedIn);
  const unreadCount = useLastCount(feed);
  const all = useInboxList('ALL', { when: signedIn, onRefused: sendAway });
  const unread = useInboxList('UNREAD', { when: signedIn && unreadOpened, onRefused: sendAway });
  const [readHere, setReadHere] = useState<ReadonlySet<string>>(new Set());
  const [readFailed, setReadFailed] = useState<string>();
  const [markAll, setMarkAll] = useState<MarkAllState>('idle');
  const [announcement, setAnnouncement] = useState<InboxAnnouncement>();

  const arrive = useEffectEvent((arrived: ReceivedNotification) => {
    all.add(arrived, readHere);
    unread.add(arrived, readHere);
    const { name, rest } = notificationSentence(toNotificationRow(arrived, new Date()));
    setAnnouncement({ id: arrived.id, text: notificationCopy.arrived(`${name}${rest}`) });
  });
  const readAgain = useEffectEvent(() => {
    void all.refresh();
    void unread.refresh();
  });
  useEffect(() => {
    if (!feed) return;
    const stops = [feed.onArrival(arrive), feed.onStale(readAgain), feed.onSeen(readAgain)];
    return () => stops.forEach((stop) => stop());
  }, [feed]);
  // A mark that failed here may have reached the service, and what came on its line meanwhile may be counted wrong: only the
  // service knows both.
  useEffect(() => {
    if (readFailed) readAgain();
  }, [readFailed]);

  async function read(id: string) {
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
    // The count outlives this list (the window under the bell closes when its row is pressed), so it is read again from here.
    feed?.refreshCount();
    setReadHere((current) => new Set([...current].filter((read) => read !== id)));
    if (!answer || !sendAway(answer)) setReadFailed(id);
  }

  async function readAll() {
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

  /** Deletes rows from the inbox. The lists are read again, for the rows that take their place and what came meanwhile. */
  async function remove(ids: readonly string[]): Promise<Removal> {
    const { removed, refusal } = await removeInParts(
      ids,
      HIDE_NOTIFICATIONS_MAX_IDS,
      notificationsApi.hide,
    );
    if (removed.length > 0) {
      all.remove(removed);
      unread.remove(removed);
    }
    if (refusal && sendAway(refusal)) return 'leaving';
    feed?.refreshCount();
    void all.refresh();
    void unread.refresh();
    if (removed.length < ids.length) return refusal ? 'refused' : 'unreached';
    sayDone(pickCopy.removed(removed.length, '개'));
    return 'done';
  }

  const draw = ({ state, more, loadMore, retry }: typeof all): InboxList => ({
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

  return {
    all: draw(all),
    unread: draw(unread),
    unreadAgain: () => void unread.refresh(),
    state: { unreadCount, readFailed, markAll, announcement },
    onRead: (id: string) => void read(id),
    onMarkAll: () => void readAll(),
    remove,
  };
}
