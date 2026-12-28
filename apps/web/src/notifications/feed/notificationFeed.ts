import {
  NOTIFICATION_REALTIME_EVENT_NAME,
  NOTIFICATION_REALTIME_NAMESPACE,
  receivedNotificationCreatedEventSchema,
  type MarkNotificationTargetReadRequest,
  type ReceivedNotification,
} from '@repo/notifications-contract';
import { createRealtimeConnection } from '@/realtime/realtimeConnection';
import { notificationsApi } from '../api/notificationsApi';

/** How long the connection outlives the last page that follows it, so moving between pages keeps it. */
export const LEAVE_MS = 3_000;
/** How long a hidden tab keeps its connection. A member may hold five, and coming back reads everything again. */
export const HIDDEN_MS = 60_000;

export type NotificationFeed = {
  /** A signed-in page is on the screen; the answer ends it. Each page reads the count again. */
  readonly follow: () => () => void;
  /** Null until the service has answered. */
  readonly unreadCount: () => number | null;
  readonly onUnreadCount: (listener: () => void) => () => void;
  readonly refreshCount: () => void;
  /** Marks read what a page has shown of one inquiry, report or measure; false when that did not reach the service. */
  readonly markSeen: (seen: MarkNotificationTargetReadRequest) => Promise<boolean>;
  /** A notification the service sent. The same one may come twice. */
  readonly onArrival: (listener: (notification: ReceivedNotification) => void) => () => void;
  /** Something may have been missed (a new connection, a tab shown again, the network back): read the list again. */
  readonly onStale: (listener: () => void) => () => void;
  /** `markSeen` marked something: a list on the same page (the window under the bell) shows it unread. */
  readonly onSeen: (listener: () => void) => () => void;
};

function listeners<Value>() {
  const all = new Set<(value: Value) => void>();
  return {
    add: (listener: (value: Value) => void) => {
      all.add(listener);
      return () => void all.delete(listener);
    },
    tell: (value: Value) => all.forEach((listener) => listener(value)),
  };
}

// The member's notifications as every signed-in page follows them: the unread count and what arrives. The service's
// count is the only count (an arrival reads it again instead of adding one), so a repeated or a missed event never
// leaves it wrong (notification-inbox.md NI-R2).
export function createNotificationFeed(): NotificationFeed {
  const counts = listeners<void>();
  const arrivals = listeners<ReceivedNotification>();
  const stale = listeners<void>();
  const seenHere = listeners<void>();
  let count: number | null = null;
  let followers = 0;
  let reading = false;
  let readAgain = false;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let hiding: ReturnType<typeof setTimeout> | undefined;

  function setCount(next: number | null) {
    if (next === count) return;
    count = next;
    counts.tell();
  }

  // One read at a time, and one more after it when something changed meanwhile, so an older answer never lands last.
  function refreshCount() {
    if (reading) {
      readAgain = true;
      return;
    }
    reading = true;
    void notificationsApi
      .unreadCount()
      .then(
        (answer) => {
          if (answer.ok) setCount(answer.data.unreadCount);
          else if (answer.status === 401 || answer.status === 403) setCount(0);
        },
        () => undefined,
      )
      .finally(() => {
        reading = false;
        if (!readAgain) return;
        readAgain = false;
        refreshCount();
      });
  }

  async function markSeen(seen: MarkNotificationTargetReadRequest) {
    const answer = await notificationsApi.markTargetRead(seen).catch(() => null);
    if (answer?.ok && answer.data.updatedCount > 0) {
      refreshCount();
      seenHere.tell();
    }
    return answer?.ok === true;
  }

  function readEverything() {
    refreshCount();
    stale.tell();
  }

  const connection = createRealtimeConnection({
    namespace: NOTIFICATION_REALTIME_NAMESPACE,
    eventName: NOTIFICATION_REALTIME_EVENT_NAME,
    onEvent: (event) => {
      const arrived = receivedNotificationCreatedEventSchema.safeParse(event);
      // An event of a later version cannot be drawn; the list read can.
      if (!arrived.success) return readEverything();
      arrivals.tell(arrived.data.payload.notification);
      refreshCount();
    },
    onOpen: readEverything,
    onEnd: readEverything,
  });

  const shown = () => document.visibilityState === 'visible';
  function handleVisibility() {
    clearTimeout(hiding);
    if (shown()) {
      readEverything();
      connection.start();
    } else hiding = setTimeout(connection.stop, HIDDEN_MS);
  }
  // A hidden tab waits until it is shown, so the tabs behind a waking laptop do not take the member's connections.
  function handleOnline() {
    if (shown()) handleVisibility();
  }

  function begin() {
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
  }
  function end() {
    leaving = undefined;
    clearTimeout(hiding);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('online', handleOnline);
    connection.stop();
    setCount(null);
  }

  return {
    follow: () => {
      if (leaving !== undefined) {
        clearTimeout(leaving);
        leaving = undefined;
      } else if (followers === 0) begin();
      followers += 1;
      refreshCount();
      connection.start();
      if (!shown()) handleVisibility();
      return () => {
        followers -= 1;
        if (followers === 0) leaving = setTimeout(end, LEAVE_MS);
      };
    },
    unreadCount: () => count,
    onUnreadCount: counts.add,
    refreshCount,
    markSeen,
    onArrival: arrivals.add,
    onStale: stale.add,
    onSeen: seenHere.add,
  };
}
