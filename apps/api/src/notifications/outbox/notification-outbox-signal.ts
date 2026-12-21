import type { Prisma } from '@repo/database/client';
import { notifyChannel } from '@repo/database/sql';
import type { RealtimeListenPort } from '../../realtime/listen/realtime-listen.port.js';

const NOTIFICATION_OUTBOX_CHANNEL_BASE = 'notification_outbox';
/** A fixed value: the signal only says that rows are waiting, and the dispatcher reads them from the table. */
const NOTIFICATION_OUTBOX_SIGNAL = 'wake';

export function notificationOutboxChannel(listen: Pick<RealtimeListenPort, 'channelName'>) {
  return listen.channelName(NOTIFICATION_OUTBOX_CHANNEL_BASE);
}

/** Wakes the dispatcher of every API instance when `tx` commits; a rolled back transaction sends nothing. */
export async function signalNotificationOutbox(
  tx: Pick<Prisma.TransactionClient, '$queryRawTyped'>,
  listen: Pick<RealtimeListenPort, 'channelName'>,
) {
  await tx.$queryRawTyped(
    notifyChannel(notificationOutboxChannel(listen), NOTIFICATION_OUTBOX_SIGNAL),
  );
}
