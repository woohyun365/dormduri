import type { Prisma } from '@repo/database/client';

export const NOTIFICATION_MAIL_CHOICES = Symbol('NOTIFICATION_MAIL_CHOICES');

/** A support notification whose mail copy is about to go: its recipient and the ticket it points at. */
export type NotificationMailChoiceRef = { recipientUserId: string; ticketId: string };

/**
 * Whether the recipient takes mail about their own ticket now. A ticket of another member and a ticket that is gone answer
 * no (docs/policies/support-communication.md SC-R5).
 */
export type NotificationMailChoiceReader = (
  client: Prisma.TransactionClient,
  ref: NotificationMailChoiceRef,
) => Promise<boolean>;

/**
 * Where support registers the reader of the mail choice a member keeps on a ticket. As with the ticket titles
 * (NotificationSubjectReaderRegistry), notifications own this port and never import support.
 */
export type NotificationMailChoiceRegistry = {
  registerSupportTicketMailChoice(reader: NotificationMailChoiceReader): void;
  /**
   * Whether the decision on the recipient's appeal goes by mail. It has a reader of its own because the decision on a
   * suspension or a permanent ban goes whatever the member chose on the ticket.
   */
  registerAppealDecisionMail(reader: NotificationMailChoiceReader): void;
};
