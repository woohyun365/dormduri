import { CHAT_THREAD_NOTIFICATION_WRITER } from '../application/ports/chat-thread-notification-writer.port.js';
import { NOTIFICATION_ENFORCEMENT_MAILS } from '../application/ports/notification-enforcement-mail.port.js';
import { NOTIFICATION_MAIL_CHOICES } from '../application/ports/notification-mail-choice.port.js';
import { NOTIFICATION_SUBJECT_READERS } from '../application/ports/notification-subject-reader.port.js';
import { NOTIFICATION_WRITER } from '../application/ports/notification-writer.port.js';
import { NotificationQueryService } from '../queries/notification-query.service.js';

export const NOTIFICATIONS_EXPORTS = [
  NotificationQueryService,
  NOTIFICATION_WRITER,
  CHAT_THREAD_NOTIFICATION_WRITER,
  NOTIFICATION_SUBJECT_READERS,
  NOTIFICATION_MAIL_CHOICES,
  NOTIFICATION_ENFORCEMENT_MAILS,
];
