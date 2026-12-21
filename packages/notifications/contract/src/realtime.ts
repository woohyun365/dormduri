import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';
import { notificationSchema } from './notification.js';
import { receivedNotificationSchema } from './received.js';

// The Socket.IO namespace of the user API and the one event name it sends on it.
export const NOTIFICATION_REALTIME_NAMESPACE = '/notifications';
export const NOTIFICATION_REALTIME_EVENT_NAME = 'notification.event';

const eventIdSchema = z.string().trim().min(1).max(128);

// Version 2 carries the notification of this contract. The API may send one event twice, so a client keys on the
// notification id.
export const notificationCreatedEventSchema = z.strictObject({
  schemaVersion: z.literal(2),
  eventId: eventIdSchema,
  eventType: z.literal('notification.created'),
  occurredAt: isoDateTimeStringSchema,
  payload: z.strictObject({ notification: notificationSchema }),
});

// The same event as a client reads it (received.ts).
export const receivedNotificationCreatedEventSchema = z.object({
  ...notificationCreatedEventSchema.shape,
  payload: z.object({ notification: receivedNotificationSchema }),
});

export type NotificationCreatedEvent = z.infer<typeof notificationCreatedEventSchema>;
export type ReceivedNotificationCreatedEvent = z.infer<
  typeof receivedNotificationCreatedEventSchema
>;
