import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type {
  NotificationSubjectReader,
  NotificationSubjectReaderRegistry,
} from '../application/ports/notification-subject-reader.port.js';
import type { NotificationRecord } from './notification-presenter.js';

/** The registered subject readers. A support notification cannot be sent until support registered its reader. */
@Injectable()
export class NotificationSubjectReaders implements NotificationSubjectReaderRegistry {
  private supportTicketSubjects: NotificationSubjectReader | null = null;

  registerSupportTicketSubjects(reader: NotificationSubjectReader): void {
    if (this.supportTicketSubjects) {
      throw new Error('A reader of support ticket subjects is already registered');
    }
    this.supportTicketSubjects = reader;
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
