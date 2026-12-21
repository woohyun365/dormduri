import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';
import { notificationIdSchema, notificationSchema } from './notification.js';
import { receivedNotificationSchema } from './received.js';

export const NOTIFICATION_LIST_MAX_LIMIT = 50;
export const MARK_NOTIFICATIONS_READ_MAX_IDS = 50;

const cursorSchema = z.string().trim().min(1).max(512);
const countSchema = z.number().int().min(0);

// UNREAD lists the unread notifications only, newest first like ALL.
export const notificationListFilterSchema = z.enum(['ALL', 'UNREAD']);

export const listNotificationsQuerySchema = z.strictObject({
  cursor: cursorSchema.optional().nullable(),
  limit: z.coerce.number().int().min(1).max(NOTIFICATION_LIST_MAX_LIMIT).optional().default(20),
  filter: notificationListFilterSchema.optional().default('ALL'),
});

// The answer to a bulk read holds the changed count only: an id of another member and an id that does not exist are not
// told apart from one that was already read.
export const markNotificationsReadRequestSchema = z.strictObject({
  notificationIds: z
    .array(notificationIdSchema)
    .min(1)
    .max(MARK_NOTIFICATIONS_READ_MAX_IDS)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'notificationIds must not repeat an id',
    }),
});

const pageInfoSchema = z.strictObject({
  hasNextPage: z.boolean(),
  nextCursor: cursorSchema.nullable(),
});

// Responses the API sends (strict).
export const notificationListResponseSchema = z.strictObject({
  items: z.array(notificationSchema),
  pageInfo: pageInfoSchema,
});

export const notificationUnreadCountResponseSchema = z.strictObject({
  unreadCount: countSchema,
});

export const markNotificationReadResponseSchema = z.strictObject({
  id: notificationIdSchema,
  readAt: isoDateTimeStringSchema,
});

// The answer to reading several notifications and to reading all of them.
export const markNotificationsReadResponseSchema = z.strictObject({
  updatedCount: countSchema,
  readAt: isoDateTimeStringSchema,
});

// The same responses as a client reads them: unknown fields are dropped (received.ts).
export const receivedNotificationListResponseSchema = z.object({
  items: z.array(receivedNotificationSchema),
  pageInfo: z.object(pageInfoSchema.shape),
});

export const receivedNotificationUnreadCountResponseSchema = z.object(
  notificationUnreadCountResponseSchema.shape,
);

export const receivedMarkNotificationReadResponseSchema = z.object(
  markNotificationReadResponseSchema.shape,
);

export const receivedMarkNotificationsReadResponseSchema = z.object(
  markNotificationsReadResponseSchema.shape,
);

export type NotificationListFilter = z.infer<typeof notificationListFilterSchema>;
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type MarkNotificationsReadRequest = z.infer<typeof markNotificationsReadRequestSchema>;
export type NotificationListResponse = z.infer<typeof notificationListResponseSchema>;
export type NotificationUnreadCountResponse = z.infer<typeof notificationUnreadCountResponseSchema>;
export type MarkNotificationReadResponse = z.infer<typeof markNotificationReadResponseSchema>;
export type MarkNotificationsReadResponse = z.infer<typeof markNotificationsReadResponseSchema>;
export type ReceivedNotificationListResponse = z.infer<
  typeof receivedNotificationListResponseSchema
>;
