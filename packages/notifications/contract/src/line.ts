import { z } from 'zod';
import type { NotificationTargetType } from './notification.js';

// The notifications of one inquiry, and of one report, stand on one line of the inbox. Every other notification is a line
// of its own (docs/policies/notification-inbox.md NI-R18).
export const NOTIFICATION_LINE_TARGET_TYPES = [
  'SUPPORT_TICKET',
  'REPORT',
] as const satisfies readonly NotificationTargetType[];

const lineCountSchema = z.number().int().min(1);
// What the member reported and whom, with the same data as their own report list. The kind stays a string: with a copy of the kinds
// here, a Web built before a new one would refuse the list.
const lineReportShape = {
  targetType: z.string().trim().min(1).max(64),
  targetNickname: z.string().trim().min(1).max(80).nullable(),
  targetWithdrawn: z.boolean(),
};

// What the inbox says of a line beside its newest notification. `count` is how many notifications of the newest one's kind
// the member has not read, or read together with it. `report` names the report of a REPORT line that still exists.
export const notificationLineSchema = z.strictObject({
  count: lineCountSchema,
  report: z.strictObject(lineReportShape).nullable(),
});

export const receivedNotificationLineSchema = z.object({
  count: lineCountSchema,
  report: z.object(lineReportShape).nullable(),
});

export type NotificationLine = z.infer<typeof notificationLineSchema>;
