'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { NotificationFeed } from '../feed/notificationFeed';
import type { SeenTarget } from '../model/seenTargets';
import { useFeedCount } from './useNotificationFeed';

function onVisibility(tell: () => void) {
  document.addEventListener('visibilitychange', tell);
  return () => document.removeEventListener('visibilitychange', tell);
}

/**
 * Marks read the notifications of what a page shows, however the member came to it (NI-R19): once for each thing newly
 * shown, while the tab is in view and the member has something unread. `seen` is null until the service has answered this
 * page's own read. A mark that failed goes out again when the count or the tab changes, and is never told to the member.
 */
export function useSeenTarget(feed: NotificationFeed | null, seen: SeenTarget | null) {
  const count = useFeedCount(feed);
  const inView = useSyncExternalStore(
    onVisibility,
    () => document.visibilityState === 'visible',
    () => false,
  );
  const marked = useRef<string>(undefined);
  const { type, id } = seen?.target ?? {};
  const through = seen?.through;
  useEffect(() => {
    if (!feed || !count || !inView || !type || !id || !through) return;
    const mark = `${type}:${id}:${through}`;
    if (marked.current === mark) return;
    marked.current = mark;
    void feed.markSeen({ target: { type, id }, through }).then((done) => {
      if (!done && marked.current === mark) marked.current = undefined;
    });
  }, [feed, count, inView, type, id, through]);
}
