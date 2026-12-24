import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type {
  NotificationMailChoiceReader,
  NotificationMailChoiceRegistry,
} from '../application/ports/notification-mail-choice.port.js';
import type { NotificationRecord } from '../mappers/notification-presenter.js';

/** The registered reader of the mail choice. No mail goes until support registered it. */
@Injectable()
export class NotificationMailChoices implements NotificationMailChoiceRegistry {
  private supportTicketMailChoice: NotificationMailChoiceReader | null = null;

  registerSupportTicketMailChoice(reader: NotificationMailChoiceReader): void {
    if (this.supportTicketMailChoice) {
      throw new Error('A reader of the support ticket mail choice is already registered');
    }
    this.supportTicketMailChoice = reader;
  }

  /**
   * Whether the recipient takes the mail copy of this notification now. Only a support ticket has the choice: the notice of
   * a restriction always goes (docs/policies/notification-inbox.md NI-R17).
   */
  async wantsMail(
    client: Prisma.TransactionClient,
    record: Pick<NotificationRecord, 'recipientUserId' | 'targetType' | 'targetId'>,
  ): Promise<boolean> {
    if (record.targetType === 'ENFORCEMENT') {
      return true;
    }
    if (record.targetType !== 'SUPPORT_TICKET') {
      return false;
    }
    if (!this.supportTicketMailChoice) {
      throw new Error('No reader of the support ticket mail choice is registered');
    }
    return this.supportTicketMailChoice(client, {
      recipientUserId: record.recipientUserId,
      ticketId: record.targetId,
    });
  }
}
