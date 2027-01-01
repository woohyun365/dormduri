import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';
import {
  notificationIdSchema,
  notificationListItemSchema,
  notificationTargetTypeSchema,
} from './notification.js';
import { receivedNotificationListItemSchema } from './received.js';

export const NOTIFICATION_LIST_MAX_LIMIT = 50;
export const MARK_NOTIFICATIONS_READ_MAX_IDS = 50;
export const HIDE_NOTIFICATIONS_MAX_IDS = 50;

const cursorSchema = z.string().trim().min(1).max(512);
const countSchema = z.number().int().min(0);

// UNREAD lists the lines with an unread notification only, newest first like ALL.
export const notificationListFilterSchema = z.enum(['ALL', 'UNREAD']);

export const listNotificationsQuerySchema = z.strictObject({
  cursor: cursorSchema.optional().nullable(),
  limit: z.coerce.number().int().min(1).max(NOTIFICATION_LIST_MAX_LIMIT).optional().default(20),
  filter: notificationListFilterSchema.optional().default('ALL'),
});

// Reading a notification reads its line up to that notification: the older ones of the same inquiry or report with it, one
// that came later not. The answer to a bulk read holds the changed count only: an id of another member and an id that does
// not exist are not told apart from one that was already read.
export const markNotificationsReadRequestSchema = z.strictObject({
  notificationIds: z
    .array(notificationIdSchema)
    .min(1)
    .max(MARK_NOTIFICATIONS_READ_MAX_IDS)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'notificationIds must not repeat an id',
    }),
});

// Takes the lines of the given notifications out of the member's inbox, each up to that notification, read or not. One that
// comes to the line later shows again, alone. Ids are answered as a bulk read answers them.
export const hideNotificationsRequestSchema = z.strictObject({
  notificationIds: z
    .array(notificationIdSchema)
    .min(1)
    .max(HIDE_NOTIFICATIONS_MAX_IDS)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'notificationIds must not repeat an id',
    }),
});

// Reads what the member has seen of one inquiry, report, measure or chat: its notifications made up to `through`, the
// newest time on the page they opened. One that comes later stays unread.
export const markNotificationTargetReadRequestSchema = z.strictObject({
  target: z.strictObject({ type: notificationTargetTypeSchema, id: notificationIdSchema }),
  through: isoDateTimeStringSchema,
});

const pageInfoSchema = z.strictObject({
  hasNextPage: z.boolean(),
  nextCursor: cursorSchema.nullable(),
});

// Responses the API sends (strict).
export const notificationListResponseSchema = z.strictObject({
  items: z.array(notificationListItemSchema),
  pageInfo: pageInfoSchema,
});

// How many lines of the inbox have an unread notification.
export const notificationUnreadCountResponseSchema = z.strictObject({
  unreadCount: countSchema,
});

export const markNotificationReadResponseSchema = z.strictObject({
  id: notificationIdSchema,
  readAt: isoDateTimeStringSchema,
});

// The answer to reading several notifications, a target and all of them: the count is of notifications, not of lines.
export const markNotificationsReadResponseSchema = z.strictObject({
  updatedCount: countSchema,
  readAt: isoDateTimeStringSchema,
});

// How many notifications left the inbox, not how many lines.
export const hideNotificationsResponseSchema = z.strictObject({
  hiddenCount: countSchema,
});

// The same responses as a client reads them: unknown fields are dropped (received.ts).
export const receivedNotificationListResponseSchema = z.object({
  items: z.array(receivedNotificationListItemSchema),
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

export const receivedHideNotificationsResponseSchema = z.object(
  hideNotificationsResponseSchema.shape,
);

export type NotificationListFilter = z.infer<typeof notificationListFilterSchema>;
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type MarkNotificationsReadRequest = z.infer<typeof markNotificationsReadRequestSchema>;
export type MarkNotificationTargetReadRequest = z.infer<
  typeof markNotificationTargetReadRequestSchema
>;
export type HideNotificationsRequest = z.infer<typeof hideNotificationsRequestSchema>;
export type HideNotificationsResponse = z.infer<typeof hideNotificationsResponseSchema>;
export type NotificationListResponse = z.infer<typeof notificationListResponseSchema>;
export type NotificationUnreadCountResponse = z.infer<typeof notificationUnreadCountResponseSchema>;
export type MarkNotificationReadResponse = z.infer<typeof markNotificationReadResponseSchema>;
export type MarkNotificationsReadResponse = z.infer<typeof markNotificationsReadResponseSchema>;
export type ReceivedNotificationListResponse = z.infer<
  typeof receivedNotificationListResponseSchema
>;
