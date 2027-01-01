import type { Prisma } from '@repo/database/client';
import {
  NOTIFICATION_LINE_TARGET_TYPES,
  type NotificationTargetType,
} from '@repo/notifications-contract';

const lineTargetTypes: ReadonlySet<NotificationTargetType> = new Set(
  NOTIFICATION_LINE_TARGET_TYPES,
);

/** What `lineThrough` needs of a notification. */
export const notificationLineSelect = {
  id: true,
  targetType: true,
  targetId: true,
  createdAt: true,
} as const satisfies Prisma.UserNotificationSelect;

/** The notifications of one line up to the given one, in the order of the list (docs/policies/notification-inbox.md NI-R18). */
export function lineThrough({
  id,
  targetType,
  targetId,
  createdAt,
}: {
  id: string;
  targetType: NotificationTargetType;
  targetId: string;
  createdAt: Date;
}): Prisma.UserNotificationWhereInput {
  if (!lineTargetTypes.has(targetType)) return { id };
  return {
    targetType,
    targetId,
    OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lte: id } }],
  };
}
