import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_MAIL_CHOICES,
  type NotificationMailChoiceRegistry,
} from '../../notifications/application/ports/notification-mail-choice.port.js';
import { readOwnSupportTicketMailChoice } from '../queries/support-ticket-mail-choice.reader.js';

/** Registers the reader of the mail choice kept on a ticket (docs/policies/support-communication.md SC-R5). */
@Injectable()
export class SupportNotificationMailChoiceRegistration implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_MAIL_CHOICES)
    private readonly registry: NotificationMailChoiceRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.registerSupportTicketMailChoice((client, ref) =>
      readOwnSupportTicketMailChoice(client, {
        requesterUserId: ref.recipientUserId,
        ticketId: ref.ticketId,
      }),
    );
  }
}
