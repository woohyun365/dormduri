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

/** A report line whose name is read for the inbox: its recipient and the report it points at. */
export type NotificationReportRef = { recipientUserId: string; reportId: string };

/** What the member reported and whom, as their own report list has it: no nickname when there is none or they have left. */
export type NotificationReportName = {
  targetType: string;
  targetNickname: string | null;
  targetWithdrawn: boolean;
};

/**
 * Reads the names of the recipients' own reports, by report id. A report of another member and a report that is gone are
 * left out. The name is never stored with the notification and never goes out with a realtime event (NI-R14).
 */
export type NotificationReportNameReader = (
  refs: readonly NotificationReportRef[],
) => Promise<Map<string, NotificationReportName>>;

/**
 * Where support registers the reader of ticket titles and safety the reader of report names. Both depend on notifications
 * for its writer, so the notification module owns this port and they implement it; notifications never import them.
 */
export type NotificationSubjectReaderRegistry = {
  registerSupportTicketSubjects(reader: NotificationSubjectReader): void;
  registerReportNames(reader: NotificationReportNameReader): void;
};
