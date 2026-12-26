import { NOTIFICATION_OUTBOX_CHANNEL_BASE } from '@repo/notifications-data-access';
import type { RealtimeListenPort } from '#platform/realtime/listen/realtime-listen.port.js';

/** The outbox channel of this database schema; the writer signals on it and the dispatcher listens on it. */
export function notificationOutboxChannel(listen: Pick<RealtimeListenPort, 'channelName'>) {
  return listen.channelName(NOTIFICATION_OUTBOX_CHANNEL_BASE);
}
