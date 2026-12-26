import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_ENFORCEMENT_MAILS,
  type NotificationEnforcementMailRegistry,
} from '#engagement/notifications/application/ports/notification-enforcement-mail.port.js';
import { readEnforcementMailMeasure } from '../queries/enforcement-mail-measure.reader.js';

/** Registers the reader of the measure a restriction mail tells (docs/policies/notification-inbox.md NI-R17). */
@Injectable()
export class EnforcementNotificationMailRegistration implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_ENFORCEMENT_MAILS)
    private readonly registry: NotificationEnforcementMailRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.registerEnforcementMailMeasure(readEnforcementMailMeasure);
  }
}
