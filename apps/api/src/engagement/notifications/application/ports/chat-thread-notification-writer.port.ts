import type { Prisma } from '@repo/database/client';
import type { NotificationWriteResult } from './notification-writer.port.js';

export const CHAT_THREAD_NOTIFICATION_WRITER = Symbol('CHAT_THREAD_NOTIFICATION_WRITER');

export type ChatThreadNotificationWriter = {
  appendChatThreadCreated(
    tx: Prisma.TransactionClient,
    input: {
      threadId: string;
      actorUserId: string;
      recipientUserId: string;
      occurredAt: Date;
    },
  ): Promise<NotificationWriteResult>;
};
