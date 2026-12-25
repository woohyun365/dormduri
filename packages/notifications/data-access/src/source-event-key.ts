declare const notificationSourceEventKeyBrand: unique symbol;

/**
 * The event a notification is about. One event leaves one notification per member (docs/policies/notification-inbox.md
 * NI-R13): the writer inserts once per recipient and key. Only the functions below make a key, so a caller never builds
 * the string itself and two callers cannot spell the same event two ways.
 */
export type NotificationSourceEventKey = string & {
  readonly [notificationSourceEventKeyBrand]: true;
};

function sourceEventKey(...parts: string[]): NotificationSourceEventKey {
  for (const part of parts) {
    if (part.length === 0 || part.includes(':')) {
      throw new Error(
        '[notifications-data-access] a source event key part is empty or holds a colon',
      );
    }
  }
  return parts.join(':') as NotificationSourceEventKey;
}

export const notificationSourceEventKeys = {
  /** The member wrote a support ticket. */
  supportTicketCreated(ticketId: string) {
    return sourceEventKey('support-ticket', ticketId, 'created');
  },
  /** An operator answered: each answer message is its own event. */
  supportTicketReplied(messageId: string) {
    return sourceEventKey('support-ticket-message', messageId);
  },
  /**
   * The ticket moved to a resolved or closed state without a message. A ticket the member reopens and an operator
   * resolves again changes state at another time, so the second resolution is a new event.
   */
  supportTicketStatusChanged(input: { ticketId: string; status: string; changedAt: Date }) {
    return sourceEventKey(
      'support-ticket',
      input.ticketId,
      input.status,
      input.changedAt.toISOString().replaceAll(':', ''),
    );
  },
  /** An operator decided the appeal, which happens once. */
  supportAppealDecided(ticketId: string) {
    return sourceEventKey('support-ticket', ticketId, 'appeal-decided');
  },
  /** The member's report was received. */
  reportReceived(reportId: string) {
    return sourceEventKey('report', reportId, 'received');
  },
  /** The review of the member's report ended. */
  reportResolved(reportId: string) {
    return sourceEventKey('report', reportId, 'resolved');
  },
  /** A measure on the member: each has the notice id of its own record. */
  enforcementApplied(enforcementNoticeId: string) {
    return sourceEventKey('enforcement', enforcementNoticeId, 'applied');
  },
  /** An operator took the measure back, which happens once: a replaced one never comes back either. */
  enforcementLifted(enforcementNoticeId: string) {
    return sourceEventKey('enforcement', enforcementNoticeId, 'lifted');
  },
  /** An operator replaced the nickname. */
  nicknameEnforced(enforcementNoticeId: string) {
    return sourceEventKey('enforcement', enforcementNoticeId, 'nickname-enforced');
  },
  /** An operator took that back, which happens once. */
  nicknameRestored(enforcementNoticeId: string) {
    return sourceEventKey('enforcement', enforcementNoticeId, 'nickname-restored');
  },
  /** A conversation thread started. */
  chatThreadCreated(threadId: string) {
    return sourceEventKey('chat-thread', threadId, 'created');
  },
};
