import type { Prisma } from '@repo/database/client';

export const NOTIFICATION_SUBJECT_READERS = Symbol('NOTIFICATION_SUBJECT_READERS');

/** A support notification whose ticket title is read when it is sent: its recipient and the ticket it points at. */
export type NotificationSubjectRef = { recipientUserId: string; ticketId: string };

/**
 * Reads the titles of tickets their own requester asks about, by ticket id, in the caller's client. A ticket of another
 * member and a ticket that is gone are left out. The title is never stored (docs/policies/notification-inbox.md NI-R14).
 */
export type NotificationSubjectReader = (
  client: Prisma.TransactionClient,
  refs: readonly NotificationSubjectRef[],
) => Promise<Map<string, string>>;

/**
 * Where support registers the reader of ticket titles. Support depends on notifications for its writer, so the
 * notification module owns this port and support implements it; notifications never import support.
 */
export type NotificationSubjectReaderRegistry = {
  registerSupportTicketSubjects(reader: NotificationSubjectReader): void;
};
