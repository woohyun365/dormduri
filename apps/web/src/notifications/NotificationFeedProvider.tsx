'use client';

import { createContext, useState, type ReactNode } from 'react';
import { NotificationWindowContext } from '@/screens/ui/nav/notificationWindow';
import type { NotificationFeed } from './feed/notificationFeed';

type LoadFeed = () => Promise<NotificationFeed>;

/** Loads the document's one feed; null where no provider stands, and a page then shows no count. */
export const NotificationFeedContext = createContext<LoadFeed | null>(null);

function loadOnce(): LoadFeed {
  let loading: Promise<NotificationFeed> | undefined;
  return () =>
    (loading ??= import('./feed/notificationFeed').then(
      ({ createNotificationFeed }) => createNotificationFeed(),
      (error: unknown) => {
        loading = undefined;
        throw error;
      },
    ));
}

const loadWindow = () => import('./NotificationWindow').then((module) => module.NotificationWindow);

// Stands in the root layout so one connection serves every page of the document. The feed and the websocket client load
// with the first signed-in page that follows it, so the landing, legal and login pages never fetch them. The window under
// the bell loads with the first press of the bell.
export function NotificationFeedProvider({
  load,
  children,
}: {
  /** Another feed, for a test. */
  load?: LoadFeed;
  children: ReactNode;
}) {
  const [loadFeed] = useState<LoadFeed>(() => load ?? loadOnce());
  return (
    <NotificationFeedContext value={loadFeed}>
      <NotificationWindowContext value={loadWindow}>{children}</NotificationWindowContext>
    </NotificationFeedContext>
  );
}
