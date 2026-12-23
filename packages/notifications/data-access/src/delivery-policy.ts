import type { NotificationKind } from '@repo/notifications-contract';

/** Whether a member may turn a notification kind off (docs/policies/notification-inbox.md NI-R16). */
export type NotificationOptOut = 'mandatory' | 'optional';

/** A new kind does not compile until it has a line here. */
export const NOTIFICATION_OPT_OUT_BY_KIND = {
  SUPPORT_TICKET_CREATED: 'mandatory',
  SUPPORT_TICKET_REPLIED: 'mandatory',
  SUPPORT_TICKET_RESOLVED: 'mandatory',
  REPORT_RECEIVED: 'mandatory',
  CHAT_THREAD_CREATED: 'optional',
} as const satisfies Record<NotificationKind, NotificationOptOut>;

export type NotificationChannel = 'INBOX';

const INBOX_ONLY: readonly NotificationChannel[] = ['INBOX'];
const CHANNELS_BY_OPT_OUT: Record<NotificationOptOut, readonly NotificationChannel[]> = {
  mandatory: INBOX_ONLY,
  optional: INBOX_ONLY,
};

/** The one place that decides where a notification goes (NI-R17). A member's own settings will be read here too. */
export function notificationChannels(kind: NotificationKind): readonly NotificationChannel[] {
  return CHANNELS_BY_OPT_OUT[NOTIFICATION_OPT_OUT_BY_KIND[kind]];
}
