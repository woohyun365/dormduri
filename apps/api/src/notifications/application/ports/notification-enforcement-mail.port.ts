import type { Prisma } from '@repo/database/client';

export const NOTIFICATION_ENFORCEMENT_MAILS = Symbol('NOTIFICATION_ENFORCEMENT_MAILS');

/** A notice of a suspension or a permanent ban whose mail copy is about to go: its recipient and the notice id. */
export type NotificationEnforcementMailRef = {
  recipientUserId: string;
  enforcementNoticeId: string;
};

/** What the mail says of the measure: which it is, and until when a suspension lasts (null has no end set). */
export type NotificationEnforcementMailMeasure =
  { kind: 'SUSPENSION'; until: Date | null } | { kind: 'PERMANENT_BAN' };

/**
 * The recipient's own suspension or permanent ban while it is in force at `now`. A measure that was revoked or replaced,
 * one that ended, one of another member and one that is gone answer null, and no mail goes
 * (docs/policies/notification-inbox.md NI-R17).
 */
export type NotificationEnforcementMailReader = (
  client: Prisma.TransactionClient,
  ref: NotificationEnforcementMailRef,
  now: Date,
) => Promise<NotificationEnforcementMailMeasure | null>;

/**
 * Where social safety registers the reader of a measure. As with the mail choice of a ticket
 * (NotificationMailChoiceRegistry), notifications own this port and never import social safety.
 */
export type NotificationEnforcementMailRegistry = {
  registerEnforcementMailMeasure(reader: NotificationEnforcementMailReader): void;
};
