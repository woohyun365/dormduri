import type { NotificationKind, NotifiedEnforcement } from '@repo/notifications-contract';

/** Whether a member may turn a notification kind off (docs/policies/notification-inbox.md NI-R16). */
export type NotificationOptOut = 'mandatory' | 'optional';

/** A new kind does not compile until it has a line here. */
export const NOTIFICATION_OPT_OUT_BY_KIND = {
  SUPPORT_TICKET_CREATED: 'mandatory',
  SUPPORT_TICKET_REPLIED: 'mandatory',
  SUPPORT_TICKET_RESOLVED: 'mandatory',
  SUPPORT_APPEAL_RESOLVED: 'mandatory',
  REPORT_RECEIVED: 'mandatory',
  REPORT_RESOLVED: 'mandatory',
  ENFORCEMENT_APPLIED: 'mandatory',
  ENFORCEMENT_LIFTED: 'mandatory',
  NICKNAME_ENFORCED: 'mandatory',
  NICKNAME_RESTORED: 'mandatory',
  PROFILE_FEEDBACK: 'mandatory',
  CHAT_THREAD_CREATED: 'optional',
} as const satisfies Record<NotificationKind, NotificationOptOut>;

export type NotificationChannel = 'INBOX' | 'EMAIL';

const CHANNELS_BY_KIND = {
  SUPPORT_TICKET_CREATED: ['INBOX'],
  SUPPORT_TICKET_REPLIED: ['INBOX', 'EMAIL'],
  SUPPORT_TICKET_RESOLVED: ['INBOX', 'EMAIL'],
  SUPPORT_APPEAL_RESOLVED: ['INBOX', 'EMAIL'],
  REPORT_RECEIVED: ['INBOX'],
  REPORT_RESOLVED: ['INBOX'],
  ENFORCEMENT_APPLIED: ['INBOX'],
  ENFORCEMENT_LIFTED: ['INBOX'],
  NICKNAME_ENFORCED: ['INBOX'],
  NICKNAME_RESTORED: ['INBOX'],
  PROFILE_FEEDBACK: ['INBOX'],
  CHAT_THREAD_CREATED: ['INBOX'],
} as const satisfies Record<NotificationKind, readonly NotificationChannel[]>;

/** A member under one of these cannot open the inbox (AU-R164), so the inbox alone does not reach them. */
const MAILED_ENFORCEMENTS: readonly NotifiedEnforcement[] = ['SUSPENSION', 'PERMANENT_BAN'];

/**
 * The one place that decides where a notification goes (NI-R17): by its kind, for the notice of a measure by the measure,
 * and for a lifted measure by whether the member can use the account again because of it. A member's own settings will
 * be read here too. EMAIL means a mail may go: for a support notification the mail dispatcher of the user API reads the
 * member's choice on the ticket when it sends (docs/policies/support-communication.md SC-R5).
 */
export function notificationChannels(
  kind: NotificationKind,
  enforcement?: NotifiedEnforcement,
  accountReopened = false,
): readonly NotificationChannel[] {
  if (
    kind === 'ENFORCEMENT_APPLIED' &&
    enforcement !== undefined &&
    MAILED_ENFORCEMENTS.includes(enforcement)
  ) {
    return ['INBOX', 'EMAIL'];
  }
  if (kind === 'ENFORCEMENT_LIFTED' && accountReopened) return ['INBOX', 'EMAIL'];
  return CHANNELS_BY_KIND[kind];
}
