'use client';

import { useEffect, useState } from 'react';
import { recall, remember, type Keep } from '@/auth/pageMemory';
import type { NotificationFeed } from '@/notifications/feed/notificationFeed';
import { useFeedCount, useNotificationFeed } from '@/notifications/hooks/useNotificationFeed';
import { useSeenTarget } from '@/notifications/hooks/useSeenTarget';
import type { SeenTarget } from '@/notifications/model/seenTargets';
import { useMemoryLogin } from './usePageRead';

const countKeep: Keep<number> = { name: 'unread' };

/** The feed's unread count and, until it tells one, the last one the tab knows; null when there is neither. */
export function useLastCount(feed: NotificationFeed | null): number | null {
  const count = useFeedCount(feed);
  const login = useMemoryLogin();
  const [last] = useState(() => ({ login, count: recall(countKeep)?.value ?? null }));
  useEffect(() => {
    if (count !== null) remember(countKeep, count, login);
  }, [count, login]);
  return count ?? (last.login === login ? last.count : null);
}

/**
 * The unread count for the bar of a signed-in page; 0 until it is known. A page of one thing that has notifications gives
 * what it shows of it, and those notifications are read.
 */
export function useUnreadNotifications(signedIn: boolean, seen: SeenTarget | null = null): number {
  const feed = useNotificationFeed(signedIn);
  useSeenTarget(feed, seen);
  return useLastCount(feed) ?? 0;
}
