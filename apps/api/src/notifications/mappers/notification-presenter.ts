import type { Prisma } from '@repo/database/client';
import {
  notificationSchema,
  type NotificationSender,
  type SentNotification,
} from '@repo/notifications-contract';
import {
  memberDisplayNameRelationSelect,
  toMemberDisplayName,
} from '../../members/relations/member-relation.fragments.js';
import { readOwnSupportTicketSubjects } from '../../support/queries/support-ticket-subject.reader.js';

/** The display names of the senders that are not a member (docs/policies/notification-inbox.md NI-R12). */
export const OPERATOR_SENDER_DISPLAY_NAME = '돔두리 운영팀';
export const SYSTEM_SENDER_DISPLAY_NAME = '돔두리';

/** What a notification is presented from. The sender's account is read for its display name only. */
export const notificationRecordSelect = {
  id: true,
  recipientUserId: true,
  kind: true,
  actorType: true,
  targetType: true,
  targetId: true,
  payload: true,
  readAt: true,
  createdAt: true,
  actor: memberDisplayNameRelationSelect,
} as const satisfies Prisma.UserNotificationSelect;

export type NotificationRecord = Prisma.UserNotificationGetPayload<{
  select: typeof notificationRecordSelect;
}>;

type NotificationPresentClient = Pick<Prisma.TransactionClient, 'supportTicket'>;

export function toNotificationSender(
  record: Pick<NotificationRecord, 'actorType' | 'actor'>,
): NotificationSender {
  switch (record.actorType) {
    case 'OPERATOR':
      return { type: 'OPERATOR', displayName: OPERATOR_SENDER_DISPLAY_NAME };
    case 'SYSTEM':
      return { type: 'SYSTEM', displayName: SYSTEM_SENDER_DISPLAY_NAME };
    case 'USER':
      // A member who withdrew, and an account that is gone, show the withdrawn display.
      return { type: 'USER', displayName: toMemberDisplayName(record.actor) };
  }
}

/**
 * The notification as the API sends it: target, sender kind and name, and the title of the member's own ticket for a
 * support notification. The strict contract schema fails here on a member id, a stored column or a payload that does not
 * match its kind.
 */
export function toSentNotification(
  record: NotificationRecord,
  subject: string | null,
): SentNotification {
  return notificationSchema.parse({
    id: record.id,
    kind: record.kind,
    target: { type: record.targetType, id: record.targetId },
    payload: record.payload,
    sender: toNotificationSender(record),
    subject: record.targetType === 'SUPPORT_TICKET' ? subject : null,
    readAt: record.readAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  });
}

/** The titles of the recipients' own tickets the support notifications among records point at, read at once. */
export function readNotificationSubjects(
  client: NotificationPresentClient,
  records: readonly NotificationRecord[],
): Promise<Map<string, string>> {
  return readOwnSupportTicketSubjects(
    client,
    records
      .filter((record) => record.targetType === 'SUPPORT_TICKET')
      .map((record) => ({ requesterUserId: record.recipientUserId, ticketId: record.targetId })),
  );
}

/** Presents records in their order, reading the ticket titles of all of them at once. */
export async function presentNotifications(
  client: NotificationPresentClient,
  records: readonly NotificationRecord[],
): Promise<SentNotification[]> {
  const subjects = await readNotificationSubjects(client, records);
  return records.map((record) => toSentNotification(record, subjects.get(record.targetId) ?? null));
}
