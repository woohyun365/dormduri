import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_MAIL_CHOICES,
  type NotificationMailChoiceRegistry,
} from '../../notifications/application/ports/notification-mail-choice.port.js';
import {
  readOwnSupportTicketMailChoice,
  takesOwnAppealDecisionMail,
} from '../queries/support-ticket-mail-choice.reader.js';

/** Registers the readers of whether the mail about a ticket goes (docs/policies/support-communication.md SC-R5). */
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
    this.registry.registerAppealDecisionMail((client, ref) =>
      takesOwnAppealDecisionMail(client, {
        requesterUserId: ref.recipientUserId,
        ticketId: ref.ticketId,
      }),
    );
  }
}
