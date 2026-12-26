import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import {
  NOTIFICATION_WRITER,
  type NotificationWriterPort,
} from '#engagement/notifications/application/ports/notification-writer.port.js';

/** The receipt the reporter gets from the service (docs/policies/notification-inbox.md NI-R12). */
@Injectable()
export class ReportNotificationService {
  constructor(
    @Inject(NOTIFICATION_WRITER)
    private readonly notificationWriter: NotificationWriterPort,
  ) {}

  appendReporterReceipt(
    tx: Prisma.TransactionClient,
    input: {
      reportCaseId: string;
      reporterUserId: string;
      occurredAt: Date;
    },
  ) {
    return this.notificationWriter.appendNotification(tx, {
      kind: 'REPORT_RECEIVED',
      recipientUserId: input.reporterUserId,
      sender: { type: 'SYSTEM' },
      sourceEventKey: notificationSourceEventKeys.reportReceived(input.reportCaseId),
      targetId: input.reportCaseId,
      payload: { status: 'RECEIVED', occurredAt: input.occurredAt.toISOString() },
      occurredAt: input.occurredAt,
    });
  }
}
