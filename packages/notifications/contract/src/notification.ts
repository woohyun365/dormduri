import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';
import { notificationLineSchema } from './line.js';
import { withField } from './options.js';

export const NOTIFICATION_SUBJECT_MAX_LENGTH = 120;

// The kinds a writer exists for. A change that adds a kind adds its target type and payload below in the same change:
// the records are keyed by NotificationKind, so a missing entry does not type-check.
export const notificationKindSchema = z.enum([
  'SUPPORT_TICKET_CREATED',
  'SUPPORT_TICKET_REPLIED',
  'SUPPORT_TICKET_RESOLVED',
  'SUPPORT_APPEAL_RESOLVED',
  'REPORT_RECEIVED',
  'REPORT_RESOLVED',
  'ENFORCEMENT_APPLIED',
  'ENFORCEMENT_LIFTED',
  'NICKNAME_ENFORCED',
  'NICKNAME_RESTORED',
  'PROFILE_FEEDBACK',
  'CHAT_THREAD_CREATED',
]);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

export const notificationTargetTypeSchema = z.enum([
  'SUPPORT_TICKET',
  'REPORT',
  'ENFORCEMENT',
  'CHAT_THREAD',
]);
export type NotificationTargetType = z.infer<typeof notificationTargetTypeSchema>;

// What a notification of each kind opens. The id of the target sits in `target` only, never in the payload.
export const NOTIFICATION_TARGET_TYPE_BY_KIND = {
  SUPPORT_TICKET_CREATED: 'SUPPORT_TICKET',
  SUPPORT_TICKET_REPLIED: 'SUPPORT_TICKET',
  SUPPORT_TICKET_RESOLVED: 'SUPPORT_TICKET',
  SUPPORT_APPEAL_RESOLVED: 'SUPPORT_TICKET',
  REPORT_RECEIVED: 'REPORT',
  REPORT_RESOLVED: 'REPORT',
  ENFORCEMENT_APPLIED: 'ENFORCEMENT',
  ENFORCEMENT_LIFTED: 'ENFORCEMENT',
  NICKNAME_ENFORCED: 'ENFORCEMENT',
  NICKNAME_RESTORED: 'ENFORCEMENT',
  PROFILE_FEEDBACK: 'ENFORCEMENT',
  CHAT_THREAD_CREATED: 'CHAT_THREAD',
} as const satisfies Record<NotificationKind, NotificationTargetType>;

// The measures a member is told of with ENFORCEMENT_APPLIED: the restricting sanctions, the warning and a hidden text.
export const notifiedEnforcementSchema = z.enum([
  'WARNING',
  'CONTENT_RESTRICTION',
  'SUSPENSION',
  'PERMANENT_BAN',
  'CONTENT_HIDDEN',
]);
export type NotifiedEnforcement = z.infer<typeof notifiedEnforcementSchema>;

// The measures an operator can take back. The feedback, which PROFILE_FEEDBACK tells of, is one of them.
export const liftedEnforcementSchema = z.enum(['FEEDBACK', ...notifiedEnforcementSchema.options]);
export type LiftedEnforcement = z.infer<typeof liftedEnforcementSchema>;

// Whether the nickname went back with the measure: it stays when the member chose another one or when another member uses
// the original one now.
export const restoredNicknameSchema = z.enum([
  'RESTORED',
  'KEPT_MEMBER_CHOICE',
  'KEPT_ORIGINAL_TAKEN',
]);
export type RestoredNickname = z.infer<typeof restoredNicknameSchema>;

// The reason category of a measure stays a string for the same reason as the ticket category below.
const enforcementReasonCategorySchema = z.string().trim().min(1).max(64);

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
  // The final decision on an appeal against a measure: the broad outcome only. The appeal itself says more.
  SUPPORT_APPEAL_RESOLVED: z.strictObject({
    outcome: z.enum(['UPHELD', 'REVOKED', 'CHANGED']),
    occurredAt: isoDateTimeStringSchema,
  }),
  REPORT_RECEIVED: z.strictObject({
    status: z.literal('RECEIVED'),
    occurredAt: isoDateTimeStringSchema,
  }),
  // The broad outcome only: neither the measure on the other member nor its reason or period.
  REPORT_RESOLVED: z.strictObject({
    status: z.literal('RESOLVED'),
    outcome: z.enum(['ACTION_TAKEN', 'NO_ACTION']),
    occurredAt: isoDateTimeStringSchema,
  }),
  // Neither the report nor the reporter: the page of the measure shows what the member may know.
  ENFORCEMENT_APPLIED: z.strictObject({
    enforcement: notifiedEnforcementSchema,
    reason: enforcementReasonCategorySchema,
    occurredAt: isoDateTimeStringSchema,
  }),
  // An operator took the measure back or showed the hidden text again. Neither why nor the report. `accountReopened`: the
  // account was restricted before and is not now.
  ENFORCEMENT_LIFTED: z.strictObject({
    enforcement: liftedEnforcementSchema,
    accountReopened: z.boolean(),
    occurredAt: isoDateTimeStringSchema,
  }),
  // An operator replaced the nickname with a temporary one. A kind of its own, not a value of ENFORCEMENT_APPLIED: a Web
  // built before it shows a kind it does not know as a general notification. Neither nickname is in the payload.
  NICKNAME_ENFORCED: z.strictObject({
    reason: enforcementReasonCategorySchema,
    occurredAt: isoDateTimeStringSchema,
  }),
  // An operator took that back.
  NICKNAME_RESTORED: z.strictObject({
    nickname: restoredNicknameSchema,
    occurredAt: isoDateTimeStringSchema,
  }),
  PROFILE_FEEDBACK: z.strictObject({
    reason: enforcementReasonCategorySchema,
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
    'SUPPORT_APPEAL_RESOLVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_APPEAL_RESOLVED,
    notificationPayloadSchemaByKind.SUPPORT_APPEAL_RESOLVED,
    notificationSubjectSchema.nullable(),
  ),
  sentNotificationSchema(
    'REPORT_RECEIVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.REPORT_RECEIVED,
    notificationPayloadSchemaByKind.REPORT_RECEIVED,
    z.null(),
  ),
  sentNotificationSchema(
    'REPORT_RESOLVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.REPORT_RESOLVED,
    notificationPayloadSchemaByKind.REPORT_RESOLVED,
    z.null(),
  ),
  sentNotificationSchema(
    'ENFORCEMENT_APPLIED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.ENFORCEMENT_APPLIED,
    notificationPayloadSchemaByKind.ENFORCEMENT_APPLIED,
    z.null(),
  ),
  sentNotificationSchema(
    'ENFORCEMENT_LIFTED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.ENFORCEMENT_LIFTED,
    notificationPayloadSchemaByKind.ENFORCEMENT_LIFTED,
    z.null(),
  ),
  sentNotificationSchema(
    'NICKNAME_ENFORCED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.NICKNAME_ENFORCED,
    notificationPayloadSchemaByKind.NICKNAME_ENFORCED,
    z.null(),
  ),
  sentNotificationSchema(
    'NICKNAME_RESTORED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.NICKNAME_RESTORED,
    notificationPayloadSchemaByKind.NICKNAME_RESTORED,
    z.null(),
  ),
  sentNotificationSchema(
    'PROFILE_FEEDBACK',
    NOTIFICATION_TARGET_TYPE_BY_KIND.PROFILE_FEEDBACK,
    notificationPayloadSchemaByKind.PROFILE_FEEDBACK,
    z.null(),
  ),
  sentNotificationSchema(
    'CHAT_THREAD_CREATED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.CHAT_THREAD_CREATED,
    notificationPayloadSchemaByKind.CHAT_THREAD_CREATED,
    z.null(),
  ),
]);

// One line of the inbox: its newest notification, whose id stands for the whole line, and what the line adds. `readAt` is
// null while any notification of the line is unread.
export const notificationListItemSchema = z.discriminatedUnion(
  'kind',
  withField(notificationSchema.options, { line: notificationLineSchema }),
);

export type NotificationSender = z.infer<typeof notificationSenderSchema>;
// Not named Notification: a missing import would silently take the browser global of that name.
export type SentNotification = z.infer<typeof notificationSchema>;
export type NotificationListItem = z.infer<typeof notificationListItemSchema>;
