import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type {
  NotificationReportName,
  NotificationReportNameReader,
  NotificationSubjectReader,
  NotificationSubjectReaderRegistry,
} from '../application/ports/notification-subject-reader.port.js';
import type { NotificationRecord } from './notification-presenter.js';

/** The registered readers. A support or report line cannot be sent until its domain registered its reader. */
@Injectable()
export class NotificationSubjectReaders implements NotificationSubjectReaderRegistry {
  private supportTicketSubjects: NotificationSubjectReader | null = null;
  private reportNames: NotificationReportNameReader | null = null;

  registerSupportTicketSubjects(reader: NotificationSubjectReader): void {
    if (this.supportTicketSubjects) {
      throw new Error('A reader of support ticket subjects is already registered');
    }
    this.supportTicketSubjects = reader;
  }

  registerReportNames(reader: NotificationReportNameReader): void {
    if (this.reportNames) {
      throw new Error('A reader of report names is already registered');
    }
    this.reportNames = reader;
  }

  /** The names of the recipients' own reports the report notifications among records point at, read at once. */
  async readReportNames(
    records: readonly Pick<NotificationRecord, 'recipientUserId' | 'targetType' | 'targetId'>[],
  ): Promise<Map<string, NotificationReportName>> {
    const refs = records
      .filter((record) => record.targetType === 'REPORT')
      .map((record) => ({ recipientUserId: record.recipientUserId, reportId: record.targetId }));
    if (refs.length === 0) {
      return new Map();
    }
    if (!this.reportNames) {
      throw new Error('No reader of report names is registered');
    }
    return this.reportNames(refs);
  }

  /** The titles of the recipients' own tickets the support notifications among records point at, read at once. */
  async read(
    client: Prisma.TransactionClient,
    records: readonly Pick<NotificationRecord, 'recipientUserId' | 'targetType' | 'targetId'>[],
  ): Promise<Map<string, string>> {
    const refs = records
      .filter((record) => record.targetType === 'SUPPORT_TICKET')
      .map((record) => ({ recipientUserId: record.recipientUserId, ticketId: record.targetId }));
    if (refs.length === 0) {
      return new Map();
    }
    if (!this.supportTicketSubjects) {
      throw new Error('No reader of support ticket subjects is registered');
    }
    return this.supportTicketSubjects(client, refs);
  }
}
