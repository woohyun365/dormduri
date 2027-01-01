import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_APPEAL_MAILS,
  type NotificationAppealMailRegistry,
} from '../../notifications/application/ports/notification-appeal-mail.port.js';
import { takesOwnAppealDecisionMail } from '../queries/support-appeal-mail.reader.js';

/** Registers the reader of whether the decision on an appeal goes by mail (docs/policies/support-communication.md SC-R5). */
@Injectable()
export class SupportNotificationAppealMailRegistration implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_APPEAL_MAILS)
    private readonly registry: NotificationAppealMailRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register((client, ref) =>
      takesOwnAppealDecisionMail(client, {
        requesterUserId: ref.recipientUserId,
        ticketId: ref.ticketId,
      }),
    );
  }
}
