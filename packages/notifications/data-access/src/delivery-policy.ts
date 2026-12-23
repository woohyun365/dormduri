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

export type NotificationChannel = 'INBOX' | 'EMAIL';

const CHANNELS_BY_KIND = {
  SUPPORT_TICKET_CREATED: ['INBOX'],
  SUPPORT_TICKET_REPLIED: ['INBOX', 'EMAIL'],
  SUPPORT_TICKET_RESOLVED: ['INBOX', 'EMAIL'],
  REPORT_RECEIVED: ['INBOX'],
  CHAT_THREAD_CREATED: ['INBOX'],
} as const satisfies Record<NotificationKind, readonly NotificationChannel[]>;

/**
 * The one place that decides where a notification of a kind goes (NI-R17). A member's own settings will be read here too.
 * EMAIL means a mail may go: the mail dispatcher of the user API reads the member's choice on the ticket when it sends
 * (docs/policies/support-communication.md SC-R5).
 */
export function notificationChannels(kind: NotificationKind): readonly NotificationChannel[] {
  return CHANNELS_BY_KIND[kind];
}
