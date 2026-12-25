import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { writeNotification } from '@repo/notifications-data-access';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
} from '#platform/realtime/listen/realtime-listen.port.js';
import type {
  NotificationWriteInput,
  NotificationWriteResult,
  NotificationWriterPort,
} from '../application/ports/notification-writer.port.js';
import { notificationOutboxChannel } from '../outbox/notification-outbox-signal.js';

/** Writes through the notifications data-access library on the outbox channel of this database schema. */
@Injectable()
export class CreateNotificationCommand implements NotificationWriterPort {
  constructor(
    @Inject(REALTIME_LISTEN_PORT)
    private readonly listen: Pick<RealtimeListenPort, 'channelName'>,
  ) {}

  appendNotification(
    tx: Prisma.TransactionClient,
    input: NotificationWriteInput,
  ): Promise<NotificationWriteResult> {
    return writeNotification(tx, input, { outboxChannel: notificationOutboxChannel(this.listen) });
  }
}
