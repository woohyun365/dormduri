import type { ReceivedNotification } from '@repo/notifications-contract';
import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import type { NotificationFeed } from '../feed/notificationFeed';
import { NotificationFeedProvider } from '../NotificationFeedProvider';

/** The feed a page follows, driven by the test. */
export function fakeFeed(count = 0) {
  const arrivals = new Set<(arrived: ReceivedNotification) => void>();
  const stale = new Set<() => void>();
  const seen = new Set<() => void>();
  const leave = vi.fn();
  const feed = {
    follow: vi.fn(() => leave),
    unreadCount: () => count,
    onUnreadCount: () => () => undefined,
    refreshCount: vi.fn(),
    markSeen: vi.fn(() => Promise.resolve(true)),
    onArrival: (listener) => {
      arrivals.add(listener);
      return () => void arrivals.delete(listener);
    },
    onStale: (listener) => {
      stale.add(listener);
      return () => void stale.delete(listener);
    },
    onSeen: (listener) => {
      seen.add(listener);
      return () => void seen.delete(listener);
    },
  } satisfies NotificationFeed;
  const load = () => Promise.resolve(feed);
  return {
    ...feed,
    leave,
    listening: () => arrivals.size + stale.size,
    arrive: (arrived: ReceivedNotification) => act(() => arrivals.forEach((tell) => tell(arrived))),
    /** The page behind marked what it shows. */
    see: () => act(async () => seen.forEach((tell) => tell())),
    goStale: () => act(async () => stale.forEach((tell) => tell())),
    wrapper: ({ children }: { children: ReactNode }) => (
      <NotificationFeedProvider load={load}>{children}</NotificationFeedProvider>
    ),
  };
}
