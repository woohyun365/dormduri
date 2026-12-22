import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import type { SupportTicketStatus } from '@repo/shared/support';
import {
  NOTIFICATION_WRITER,
  type NotificationWriterPort,
} from '../../notifications/application/ports/notification-writer.port.js';
import { assertSupportNotificationPayloadSafe } from '../policies/support-payload.policy.js';

type SupportNotifiedStatus = Extract<SupportTicketStatus, 'WAITING_USER' | 'RESOLVED' | 'CLOSED'>;

/**
 * Tells the requester about their ticket: the receipt comes from the service, an answer and a resolution from the
 * operators (docs/policies/notification-inbox.md NI-R12). The notification points at the ticket and holds no body.
 */
@Injectable()
export class SupportNotificationService {
  constructor(
    @Inject(NOTIFICATION_WRITER)
    private readonly notificationWriter: NotificationWriterPort,
  ) {}

  async appendTicketCreated(input: {
    tx: Prisma.TransactionClient;
    requesterUserId: string;
    supportTicketId: string;
    category: string;
    occurredAt: Date;
  }) {
    const payload = {
      status: 'OPEN' as const,
      category: input.category,
      occurredAt: input.occurredAt.toISOString(),
    };
    assertSupportNotificationPayloadSafe(payload);

    return this.notificationWriter.appendNotification(input.tx, {
      kind: 'SUPPORT_TICKET_CREATED',
      recipientUserId: input.requesterUserId,
      sender: { type: 'SYSTEM' },
      sourceEventKey: notificationSourceEventKeys.supportTicketCreated(input.supportTicketId),
      targetId: input.supportTicketId,
      payload,
      occurredAt: input.occurredAt,
    });
  }

  /**
   * An operator answer or resolution. An answer names its message, so every answer is its own notification; a resolution
   * without a message is keyed by the new status and its time, and the caller writes it only when the status really
   * changed. The notification comes from the operators and does not name the operator who acted.
   */
  async appendTicketReplied(input: {
    tx: Prisma.TransactionClient;
    requesterUserId: string;
    operatorUserId: string;
    supportTicketId: string;
    supportTicketMessageId?: string;
    status: SupportNotifiedStatus;
    occurredAt: Date;
  }) {
    return this.appendOperatorUpdate(input.tx, {
      requesterUserId: input.requesterUserId,
      supportTicketId: input.supportTicketId,
      status: input.status,
      occurredAt: input.occurredAt,
      sourceEventKey: input.supportTicketMessageId
        ? notificationSourceEventKeys.supportTicketReplied(input.supportTicketMessageId)
        : notificationSourceEventKeys.supportTicketStatusChanged({
            ticketId: input.supportTicketId,
            status: input.status,
            changedAt: input.occurredAt,
          }),
    });
  }

  private appendOperatorUpdate(
    tx: Prisma.TransactionClient,
    input: {
      requesterUserId: string;
      supportTicketId: string;
      status: SupportNotifiedStatus;
      occurredAt: Date;
      sourceEventKey: ReturnType<typeof notificationSourceEventKeys.supportTicketReplied>;
    },
  ) {
    const payload = { status: input.status, occurredAt: input.occurredAt.toISOString() };
    assertSupportNotificationPayloadSafe(payload);

    return this.notificationWriter.appendNotification(tx, {
      kind: 'SUPPORT_TICKET_REPLIED',
      recipientUserId: input.requesterUserId,
      sender: { type: 'OPERATOR' },
      sourceEventKey: input.sourceEventKey,
      targetId: input.supportTicketId,
      payload,
      occurredAt: input.occurredAt,
    });
  }
}
