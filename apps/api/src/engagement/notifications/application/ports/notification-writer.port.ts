import type { Prisma } from '@repo/database/client';
import type {
  NotificationWriteInput,
  NotificationWriteResult,
} from '@repo/notifications-data-access';

export const NOTIFICATION_WRITER = Symbol('NOTIFICATION_WRITER');

/**
 * The one place the user API writes a notification (docs/policies/notification-inbox.md NI-R1). A caller builds the
 * event key with `notificationSourceEventKeys` of @repo/notifications-data-access and passes its own transaction.
 */
export interface NotificationWriterPort {
  appendNotification(
    tx: Prisma.TransactionClient,
    input: NotificationWriteInput,
  ): Promise<NotificationWriteResult>;
}

export type { NotificationWriteInput, NotificationWriteResult };
