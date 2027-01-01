import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type {
  NotificationAppealMailReader,
  NotificationAppealMailRegistry,
} from '../application/ports/notification-appeal-mail.port.js';
import type { NotificationRecord } from '../mappers/notification-presenter.js';

/** The registered reader of whether the decision on an appeal goes by mail. None goes until support registered it. */
@Injectable()
export class NotificationAppealMails implements NotificationAppealMailRegistry {
  private reader: NotificationAppealMailReader | null = null;

  register(reader: NotificationAppealMailReader): void {
    if (this.reader) {
      throw new Error('A reader of the appeal decision mail is already registered');
    }
    this.reader = reader;
  }

  /** Whether the decision on the recipient's appeal goes by mail (docs/policies/support-communication.md SC-R5). */
  async goesByMail(
    client: Prisma.TransactionClient,
    record: Pick<NotificationRecord, 'recipientUserId' | 'targetId'>,
  ): Promise<boolean> {
    if (!this.reader) {
      throw new Error('No reader of the appeal decision mail is registered');
    }
    return this.reader(client, {
      recipientUserId: record.recipientUserId,
      ticketId: record.targetId,
    });
  }
}
