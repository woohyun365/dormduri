'use client';

import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { NotificationFeed } from '../feed/notificationFeed';
import { NotificationFeedContext } from '../NotificationFeedProvider';

/** Follows the feed while the page is signed in; null until it has loaded. */
export function useNotificationFeed(signedIn: boolean): NotificationFeed | null {
  const load = useContext(NotificationFeedContext);
  const [feed, setFeed] = useState<NotificationFeed | null>(null);
  useEffect(() => {
    if (!signedIn || !load) return;
    let left = false;
    let leave: (() => void) | undefined;
    load().then(
      (loaded) => {
        if (left) return;
        leave = loaded.follow();
        setFeed(loaded);
      },
      // The page works without its count.
      () => undefined,
    );
    return () => {
      left = true;
      leave?.();
    };
  }, [load, signedIn]);
  return signedIn ? feed : null;
}

const noListener = () => () => undefined;
const none = () => null;

/** The service's unread count; null until it is known. */
export function useFeedCount(feed: NotificationFeed | null): number | null {
  return useSyncExternalStore(feed?.onUnreadCount ?? noListener, feed?.unreadCount ?? none, none);
}

/** The unread count for the bar and the menu of a signed-in page; 0 until it is known. */
export function useUnreadNotifications(signedIn: boolean): number {
  return useFeedCount(useNotificationFeed(signedIn)) ?? 0;
}
