import type { Prisma } from '@repo/database/client';
import { notifyChannel } from '@repo/database/sql';
import {
  NOTIFICATION_TARGET_TYPE_BY_KIND,
  notificationPayloadSchemaByKind,
  type NotificationKind,
  type NotificationPayload,
} from '@repo/notifications-contract';
import { notificationChannels } from './delivery-policy.js';
import { NOTIFICATION_OUTBOX_SIGNAL } from './outbox-signal.js';
import type { NotificationSourceEventKey } from './source-event-key.js';

/** Who the notification is from. Only a member sender has an account (docs/policies/notification-inbox.md NI-R12). */
export type NotificationWriteSender =
  { type: 'USER'; userId: string } | { type: 'OPERATOR' } | { type: 'SYSTEM' };

type NotificationWriteInputOf<Kind extends NotificationKind> = {
  kind: Kind;
  recipientUserId: string;
  sender: NotificationWriteSender;
  sourceEventKey: NotificationSourceEventKey;
  /** The id of what the notification opens; its type follows from the kind. */
  targetId: string;
  payload: NotificationPayload<Kind>;
  occurredAt: Date;
};

export type NotificationWriteInput = {
  [Kind in NotificationKind]: NotificationWriteInputOf<Kind>;
}[NotificationKind];

export type NotificationWriteResult = {
  notificationId: string;
  /** False when the recipient already has the notification of this event: nothing was written or signalled. */
  created: boolean;
};

export type NotificationWriterClient = Pick<
  Prisma.TransactionClient,
  'userNotification' | 'notificationOutboxEvent' | 'notificationMailOutboxEvent' | '$queryRawTyped'
>;

export type NotificationWriteOptions = {
  /** The channel the dispatchers of this database listen on (the API names it per schema). */
  outboxChannel: string;
};

/**
 * Writes one notification, its outbox row, the mail row of one that also goes by mail, and the wake signal in the
 * caller's transaction (docs/policies/notification-inbox.md NI-R1, NI-R15, NI-R17). A rolled back caller leaves none of
 * them. The payload must match the schema of its kind, which allows state, category and time only. When the recipient
 * already has the notification of this event, the insert does nothing and no outbox row, mail row or signal follows.
 */
export async function writeNotification(
  tx: NotificationWriterClient,
  input: NotificationWriteInput,
  options: NotificationWriteOptions,
): Promise<NotificationWriteResult> {
  // Every kind goes to the inbox; a mail is a copy of it. A kind without the inbox must not be lost without a word (NI-R17).
  const channels = notificationChannels(
    input.kind,
    input.kind === 'ENFORCEMENT_APPLIED' ? input.payload.enforcement : undefined,
    input.kind === 'ENFORCEMENT_LIFTED' && input.payload.accountReopened,
  );
  if (!channels.includes('INBOX')) {
    throw new Error(`[notifications-data-access] ${input.kind} has no inbox channel`);
  }
  const payload = notificationPayloadSchemaByKind[input.kind].parse(input.payload);
  const inserted = await tx.userNotification.createManyAndReturn({
    data: [
      {
        recipientUserId: input.recipientUserId,
        kind: input.kind,
        actorType: input.sender.type,
        actorUserId: input.sender.type === 'USER' ? input.sender.userId : null,
        sourceEventKey: input.sourceEventKey,
        targetType: NOTIFICATION_TARGET_TYPE_BY_KIND[input.kind],
        targetId: input.targetId,
        payload,
        createdAt: input.occurredAt,
      },
    ],
    skipDuplicates: true,
    select: { id: true },
  });

  const notification = inserted[0];
  if (!notification) {
    const existing = await tx.userNotification.findUnique({
      where: {
        recipientUserId_sourceEventKey: {
          recipientUserId: input.recipientUserId,
          sourceEventKey: input.sourceEventKey,
        },
      },
      select: { id: true },
    });
    if (!existing) {
      throw new Error('[notifications-data-access] the notification of this event is not visible');
    }
    return { notificationId: existing.id, created: false };
  }

  await tx.notificationOutboxEvent.create({
    data: {
      notificationId: notification.id,
      availableAt: input.occurredAt,
      createdAt: input.occurredAt,
    },
    select: { id: true },
  });
  if (channels.includes('EMAIL')) {
    await tx.notificationMailOutboxEvent.create({
      data: {
        notificationId: notification.id,
        availableAt: input.occurredAt,
        createdAt: input.occurredAt,
      },
      select: { id: true },
    });
  }
  await tx.$queryRawTyped(notifyChannel(options.outboxChannel, NOTIFICATION_OUTBOX_SIGNAL));

  return { notificationId: notification.id, created: true };
}
