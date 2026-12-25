import { Injectable } from '@nestjs/common';
import type {
  NotificationEnforcementMailReader,
  NotificationEnforcementMailRegistry,
} from '../application/ports/notification-enforcement-mail.port.js';

/** The registered reader of the measure a restriction mail is about. No such mail goes until social safety registered it. */
@Injectable()
export class NotificationEnforcementMails implements NotificationEnforcementMailRegistry {
  private reader: NotificationEnforcementMailReader | null = null;

  registerEnforcementMailMeasure(reader: NotificationEnforcementMailReader): void {
    if (this.reader) {
      throw new Error('A reader of the enforcement mail measure is already registered');
    }
    this.reader = reader;
  }

  /** The measure as it stands at `now`, or null when its mail should not go any more. */
  readonly measure: NotificationEnforcementMailReader = async (client, ref, now) => {
    if (!this.reader) {
      throw new Error('No reader of the enforcement mail measure is registered');
    }
    return this.reader(client, ref, now);
  };
}
