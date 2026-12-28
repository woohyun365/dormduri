'use client';

import type { ReceivedNotification } from '@repo/notifications-contract';
import { useEffect, useEffectEvent } from 'react';
import { useNotificationFeed } from '@/notifications/hooks/useNotificationFeed';
import { useSeenTarget } from '@/notifications/hooks/useSeenTarget';
import type { SeenTarget } from '@/notifications/model/seenTargets';
import { useLastCount } from './useUnreadNotifications';

/**
 * Tells an open page of a signed-in member when to read again: a notification arrived, or some may have been missed. A
 * suspended or banned member gets none (AU-R164), so coming back to the tab or the network says it for them. Returns the
 * unread count for the bar; 0 until it is known. `seen` is what the page shows now of what it opened: its notifications
 * are read.
 */
export function useNotificationSignals(
  {
    signedIn,
    restricted,
    seen,
  }: { signedIn: boolean; restricted: boolean; seen: SeenTarget | null },
  {
    onArrival,
    onStale,
  }: { onArrival: (arrived: ReceivedNotification) => void; onStale: () => void },
): number {
  const feed = useNotificationFeed(signedIn && !restricted);
  useSeenTarget(feed, seen);
  const hear = useEffectEvent(onArrival);
  const readAgain = useEffectEvent(onStale);
  useEffect(() => {
    if (!signedIn) return;
    if (feed) {
      const stops = [feed.onArrival((arrived) => hear(arrived)), feed.onStale(() => readAgain())];
      return () => stops.forEach((stop) => stop());
    }
    const handleBack = () => {
      if (document.visibilityState === 'visible') readAgain();
    };
    document.addEventListener('visibilitychange', handleBack);
    window.addEventListener('online', handleBack);
    return () => {
      document.removeEventListener('visibilitychange', handleBack);
      window.removeEventListener('online', handleBack);
    };
  }, [feed, signedIn]);
  return useLastCount(feed) ?? 0;
}
