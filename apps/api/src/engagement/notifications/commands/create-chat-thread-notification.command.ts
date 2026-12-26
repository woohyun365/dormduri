import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import { type ChatThreadNotificationWriter } from '../application/ports/chat-thread-notification-writer.port.js';
import {
  NOTIFICATION_WRITER,
  type NotificationWriteResult,
  type NotificationWriterPort,
} from '../application/ports/notification-writer.port.js';

/** The member who starts a thread tells the other member; nobody is told about their own thread. */
@Injectable()
export class CreateChatThreadNotificationCommand implements ChatThreadNotificationWriter {
  constructor(
    @Inject(NOTIFICATION_WRITER)
    private readonly notificationWriter: NotificationWriterPort,
  ) {}

  async appendChatThreadCreated(
    tx: Prisma.TransactionClient,
    input: {
      threadId: string;
      actorUserId: string;
      recipientUserId: string;
      occurredAt: Date;
    },
  ): Promise<NotificationWriteResult> {
    if (input.actorUserId === input.recipientUserId) {
      return { notificationId: '', created: false };
    }

    return this.notificationWriter.appendNotification(tx, {
      kind: 'CHAT_THREAD_CREATED',
      recipientUserId: input.recipientUserId,
      sender: { type: 'USER', userId: input.actorUserId },
      sourceEventKey: notificationSourceEventKeys.chatThreadCreated(input.threadId),
      targetId: input.threadId,
      payload: { occurredAt: input.occurredAt.toISOString() },
      occurredAt: input.occurredAt,
    });
  }
}
