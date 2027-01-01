import type { Prisma } from '@repo/database/client';

export const NOTIFICATION_APPEAL_MAILS = Symbol('NOTIFICATION_APPEAL_MAILS');

/** The notice of a decided appeal whose mail copy is about to go: its recipient and the ticket it points at. */
export type NotificationAppealMailRef = { recipientUserId: string; ticketId: string };

/**
 * Whether the decision on the recipient's own appeal goes by mail. A ticket of another member and a ticket that is gone
 * answer no (docs/policies/support-communication.md SC-R5).
 */
export type NotificationAppealMailReader = (
  client: Prisma.TransactionClient,
  ref: NotificationAppealMailRef,
) => Promise<boolean>;

/**
 * Where support registers that reader, as only it knows what an appeal is about. As with the ticket titles
 * (NotificationSubjectReaderRegistry), notifications own this port and never import support.
 */
export type NotificationAppealMailRegistry = {
  register(reader: NotificationAppealMailReader): void;
};
