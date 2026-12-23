'use client';

import { useFeedCount, useNotificationFeed } from '@/notifications/hooks/useNotificationFeed';

/** The unread count for the bar and the menu of a signed-in page; 0 until it is known. */
export function useUnreadNotifications(signedIn: boolean): number {
  return useFeedCount(useNotificationFeed(signedIn)) ?? 0;
}
