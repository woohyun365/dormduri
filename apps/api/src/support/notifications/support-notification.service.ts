import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import {
  NOTIFICATION_WRITER,
  type NotificationWriterPort,
} from '../../notifications/application/ports/notification-writer.port.js';
import { assertSupportNotificationPayloadSafe } from '../policies/support-payload.policy.js';

/**
 * Tells the requester that their ticket was received. The receipt comes from the service
 * (docs/policies/notification-inbox.md NI-R12), points at the ticket and holds no body. The backoffice API writes the
 * notifications of an operator's answer, resolution and close.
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
}
