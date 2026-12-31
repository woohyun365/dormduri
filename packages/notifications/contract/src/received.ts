import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';
import {
  NOTIFICATION_TARGET_TYPE_BY_KIND,
  notificationIdSchema,
  notificationKindSchema,
  notificationPayloadSchemaByKind,
  notificationSenderSchema,
  notificationSubjectSchema,
  type NotificationKind,
  type NotificationTargetType,
} from './notification.js';
import { receivedNotificationLineSchema } from './line.js';
import { withField } from './options.js';

// The kind a client gives a notification whose kind its build does not know. The API never sends it.
export const UNKNOWN_NOTIFICATION_KIND = 'UNKNOWN' as const;

function receivedKnownNotificationSchema<
  Kind extends NotificationKind,
  TargetType extends NotificationTargetType,
  Payload extends z.ZodRawShape,
>(kind: Kind, targetType: TargetType, payload: z.ZodObject<Payload>) {
  return z.object({
    id: notificationIdSchema,
    kind: z.literal(kind),
    target: z.object({ type: z.literal(targetType), id: notificationIdSchema }),
    payload: z.object(payload.shape),
    sender: z.object(notificationSenderSchema.shape),
    subject: notificationSubjectSchema.nullable(),
    readAt: isoDateTimeStringSchema.nullable(),
    createdAt: isoDateTimeStringSchema,
  });
}

const knownNotificationSchema = z.discriminatedUnion('kind', [
  receivedKnownNotificationSchema(
    'SUPPORT_TICKET_CREATED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_TICKET_CREATED,
    notificationPayloadSchemaByKind.SUPPORT_TICKET_CREATED,
  ),
  receivedKnownNotificationSchema(
    'SUPPORT_TICKET_REPLIED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_TICKET_REPLIED,
    notificationPayloadSchemaByKind.SUPPORT_TICKET_REPLIED,
  ),
  receivedKnownNotificationSchema(
    'SUPPORT_TICKET_RESOLVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_TICKET_RESOLVED,
    notificationPayloadSchemaByKind.SUPPORT_TICKET_RESOLVED,
  ),
  receivedKnownNotificationSchema(
    'SUPPORT_APPEAL_RESOLVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.SUPPORT_APPEAL_RESOLVED,
    notificationPayloadSchemaByKind.SUPPORT_APPEAL_RESOLVED,
  ),
  receivedKnownNotificationSchema(
    'REPORT_RECEIVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.REPORT_RECEIVED,
    notificationPayloadSchemaByKind.REPORT_RECEIVED,
  ),
  receivedKnownNotificationSchema(
    'REPORT_RESOLVED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.REPORT_RESOLVED,
    notificationPayloadSchemaByKind.REPORT_RESOLVED,
  ),
  receivedKnownNotificationSchema(
    'ENFORCEMENT_APPLIED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.ENFORCEMENT_APPLIED,
    notificationPayloadSchemaByKind.ENFORCEMENT_APPLIED,
  ),
  receivedKnownNotificationSchema(
    'ENFORCEMENT_LIFTED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.ENFORCEMENT_LIFTED,
    notificationPayloadSchemaByKind.ENFORCEMENT_LIFTED,
  ),
  receivedKnownNotificationSchema(
    'NICKNAME_ENFORCED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.NICKNAME_ENFORCED,
    notificationPayloadSchemaByKind.NICKNAME_ENFORCED,
  ),
  receivedKnownNotificationSchema(
    'NICKNAME_RESTORED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.NICKNAME_RESTORED,
    notificationPayloadSchemaByKind.NICKNAME_RESTORED,
  ),
  receivedKnownNotificationSchema(
    'PROFILE_FEEDBACK',
    NOTIFICATION_TARGET_TYPE_BY_KIND.PROFILE_FEEDBACK,
    notificationPayloadSchemaByKind.PROFILE_FEEDBACK,
  ),
  receivedKnownNotificationSchema(
    'CHAT_THREAD_CREATED',
    NOTIFICATION_TARGET_TYPE_BY_KIND.CHAT_THREAD_CREATED,
    notificationPayloadSchemaByKind.CHAT_THREAD_CREATED,
  ),
]);

const unknownNotificationSchema = z.object({
  id: notificationIdSchema,
  kind: z
    .string()
    .min(1)
    .refine((kind) => !notificationKindSchema.safeParse(kind).success, {
      message: 'a known notification kind must match the shape of its kind',
    })
    .transform(() => UNKNOWN_NOTIFICATION_KIND),
  readAt: isoDateTimeStringSchema.nullable(),
  createdAt: isoDateTimeStringSchema,
});

// What a client reads. The API is deployed before the Web and an installed app stays on its build, so a client meets
// kinds and fields added after it was built: unknown fields are dropped and a notification of an unknown kind keeps its
// id and times only. A known kind with a missing or wrong value is a contract break and still fails. Reading the result
// again (BFF, then screen) gives the same value.
export const receivedNotificationSchema = z.union([
  knownNotificationSchema,
  unknownNotificationSchema,
]);

// One line of the inbox as a client reads it. `line` is missing only from an API older than the lines: the item is then one
// notification.
export const receivedNotificationListItemSchema = z.union([
  z.discriminatedUnion(
    'kind',
    withField(knownNotificationSchema.options, { line: receivedNotificationLineSchema.optional() }),
  ),
  unknownNotificationSchema,
]);

export type ReceivedNotification = z.infer<typeof receivedNotificationSchema>;
export type ReceivedNotificationListItem = z.infer<typeof receivedNotificationListItemSchema>;
export type ReceivedNotificationKind = ReceivedNotification['kind'];
