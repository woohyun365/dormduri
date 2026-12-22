import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';

export const NOTIFICATION_SUBJECT_MAX_LENGTH = 120;

// The kinds a writer exists for. A change that adds a kind adds its target type and payload below in the same change:
// the records are keyed by NotificationKind, so a missing entry does not type-check.
export const notificationKindSchema = z.enum([
  'SUPPORT_TICKET_CREATED',
  'SUPPORT_TICKET_REPLIED',
  'SUPPORT_TICKET_RESOLVED',
  'REPORT_RECEIVED',
  'CHAT_THREAD_CREATED',
]);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

export const notificationTargetTypeSchema = z.enum(['SUPPORT_TICKET', 'REPORT', 'CHAT_THREAD']);
export type NotificationTargetType = z.infer<typeof notificationTargetTypeSchema>;

// What a notification of each kind opens. The id of the target sits in `target` only, never in the payload.
export const NOTIFICATION_TARGET_TYPE_BY_KIND = {
  SUPPORT_TICKET_CREATED: 'SUPPORT_TICKET',
  SUPPORT_TICKET_REPLIED: 'SUPPORT_TICKET',
  SUPPORT_TICKET_RESOLVED: 'SUPPORT_TICKET',
  REPORT_RECEIVED: 'REPORT',
  CHAT_THREAD_CREATED: 'CHAT_THREAD',
} as const satisfies Record<NotificationKind, NotificationTargetType>;

// The payload the writer stores and the API sends: state, category and time only (notification-inbox.md). It holds no
// member id, target id, title or body.
export const notificationPayloadSchemaByKind = {
  // The category stays a string: with a copy of the category values here, a Web built before a new category would refuse
  // a kind it knows.
  SUPPORT_TICKET_CREATED: z.strictObject({
    status: z.literal('OPEN'),
    category: z.string().trim().min(1).max(64),
    occurredAt: isoDateTimeStringSchema,
  }),
  SUPPORT_TICKET_REPLIED: z.strictObject({
    status: z.enum(['WAITING_USER', 'RESOLVED', 'CLOSED']),
    occurredAt: isoDateTimeStringSchema,
  }),
  // An operator resolved or closed the ticket without an answer.
  SUPPORT_TICKET_RESOLVED: z.strictObject({
    status: z.enum(['RESOLVED', 'CLOSED']),
    occurredAt: isoDateTimeStringSchema,
  }),
  REPORT_RECEIVED: z.strictObject({
    status: z.literal('RECEIVED'),
    occurredAt: isoDateTimeStringSchema,
  }),
  CHAT_THREAD_CREATED: z.strictObject({
    occurredAt: isoDateTimeStringSchema,
  }),
} as const satisfies Record<NotificationKind, z.ZodObject>;

export type NotificationPayload<Kind extends NotificationKind = NotificationKind> = z.infer<
  (typeof notificationPayloadSchemaByKind)[Kind]
>;

export const notificationIdSchema = z.string().trim().min(1).max(128);

// Who the notification is from, as the member sees it. The user id of the sender never leaves the API.
export const notificationSenderSchema = z.strictObject({
  type: z.enum(['USER', 'OPERATOR', 'SYSTEM']),
  displayName: z.string().trim().min(1).max(80),
});

// The title of the member's own support ticket, read when the notification is sent and never stored with it.
export const notificationSubjectSchema = z
  .string()
  .trim()
  .min(1)
  .max(NOTIFICATION_SUBJECT_MAX_LENGTH);

function sentNotificationSchema<
  Kind extends NotificationKind,
  TargetType extends NotificationTargetType,
  Payload extends z.ZodObject,
  Subject extends z.ZodType,
>(kind: Kind, targetType: TargetType, payload: Payload, subject: Subject) {
  return z.strictObject({
    id: notificationIdSchema,
    kind: z.literal(kind),
    target: z.strictObject({ type: z.literal(targetType), id: notificationIdSchema }),
    payload,
    sender: notificationSenderSchema,
    subject,
    readAt: isoDateTimeStringSchema.nullable(),
    createdAt: isoDateTimeStringSchema,
  });
}

// What the API sends. Every object is strict, so a member id, a stored column or a new field that is not in this
// contract fails here instead of reaching the client. Clients read it with receivedNotificationSchema (received.ts).
export const notificationSchema = z.discriminatedUnion('kind', [
  sentNotificationSchema(
    'SUPPORT_TICKET_CREATED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_TICKET_CREATED,
    notificationPayloadSchemaByKind.SUPPORT_TICKET_CREATED,
    notificationSubjectSchema.nullable(),
  ),
  sentNotificationSchema(
    'SUPPORT_TICKET_REPLIED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_TICKET_REPLIED,
    notificationPayloadSchemaByKind.SUPPORT_TICKET_REPLIED,
    notificationSubjectSchema.nullable(),
  ),
  sentNotificationSchema(
    'SUPPORT_TICKET_RESOLVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_TICKET_RESOLVED,
    notificationPayloadSchemaByKind.SUPPORT_TICKET_RESOLVED,
    notificationSubjectSchema.nullable(),
  ),
  sentNotificationSchema(
    'REPORT_RECEIVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.REPORT_RECEIVED,
    notificationPayloadSchemaByKind.REPORT_RECEIVED,
    z.null(),
  ),
  sentNotificationSchema(
    'CHAT_THREAD_CREATED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.CHAT_THREAD_CREATED,
    notificationPayloadSchemaByKind.CHAT_THREAD_CREATED,
    z.null(),
  ),
]);

export type NotificationSender = z.infer<typeof notificationSenderSchema>;
// Not named Notification: a missing import would silently take the browser global of that name.
export type SentNotification = z.infer<typeof notificationSchema>;
