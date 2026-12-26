import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type {
  NotificationMailChoiceReader,
  NotificationMailChoiceRegistry,
} from '../application/ports/notification-mail-choice.port.js';
import type { NotificationRecord } from '../mappers/notification-presenter.js';

/** The registered readers of the mail choice. No mail goes until support registered them. */
@Injectable()
export class NotificationMailChoices implements NotificationMailChoiceRegistry {
  private supportTicketMailChoice: NotificationMailChoiceReader | null = null;
  private appealDecisionMail: NotificationMailChoiceReader | null = null;

  registerSupportTicketMailChoice(reader: NotificationMailChoiceReader): void {
    if (this.supportTicketMailChoice) {
      throw new Error('A reader of the support ticket mail choice is already registered');
    }
    this.supportTicketMailChoice = reader;
  }

  registerAppealDecisionMail(reader: NotificationMailChoiceReader): void {
    if (this.appealDecisionMail) {
      throw new Error('A reader of the appeal decision mail is already registered');
    }
    this.appealDecisionMail = reader;
  }

  /** Whether the decision on the recipient's appeal goes by mail (docs/policies/support-communication.md SC-R5). */
  takesAppealDecisionMail(
    client: Prisma.TransactionClient,
    record: Pick<NotificationRecord, 'recipientUserId' | 'targetId'>,
  ): Promise<boolean> {
    if (!this.appealDecisionMail) {
      throw new Error('No reader of the appeal decision mail is registered');
    }
    return this.appealDecisionMail(client, {
      recipientUserId: record.recipientUserId,
      ticketId: record.targetId,
    });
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
