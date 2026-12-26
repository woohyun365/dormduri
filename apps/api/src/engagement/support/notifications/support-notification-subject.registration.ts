import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_SUBJECT_READERS,
  type NotificationSubjectReaderRegistry,
} from '../../notifications/application/ports/notification-subject-reader.port.js';
import { readOwnSupportTicketSubjects } from '../queries/support-ticket-subject.reader.js';

/** Registers the reader of the titles support notifications show (docs/policies/notification-inbox.md NI-R14). */
@Injectable()
export class SupportNotificationSubjectRegistration implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_SUBJECT_READERS)
    private readonly registry: NotificationSubjectReaderRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.registerSupportTicketSubjects((client, refs) =>
      readOwnSupportTicketSubjects(
        client,
        refs.map((ref) => ({ requesterUserId: ref.recipientUserId, ticketId: ref.ticketId })),
      ),
    );
  }
}
