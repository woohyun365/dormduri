import type { Provider } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { NOTIFICATION_REALTIME_NAMESPACE } from '@repo/notifications-contract';
import { registerRealtimeNamespace } from '#platform/realtime/namespaces/register-realtime-namespace.js';
import emailConfig from '#platform/mail/email.config.js';
import { selectMailProvider } from '#platform/mail/mail-provider.js';
import { NotificationsService } from '../application/notifications.service.js';
import { CHAT_THREAD_NOTIFICATION_WRITER } from '../application/ports/chat-thread-notification-writer.port.js';
import { NOTIFICATION_ENFORCEMENT_MAILS } from '../application/ports/notification-enforcement-mail.port.js';
import { NOTIFICATION_APPEAL_MAILS } from '../application/ports/notification-appeal-mail.port.js';
import { NOTIFICATION_REALTIME_PUBLISHER } from '../application/ports/notification-realtime-publisher.port.js';
import { NOTIFICATION_SUBJECT_READERS } from '../application/ports/notification-subject-reader.port.js';
import { NOTIFICATION_WRITER } from '../application/ports/notification-writer.port.js';
import { CreateChatThreadNotificationCommand } from '../commands/create-chat-thread-notification.command.js';
import { CreateNotificationCommand } from '../commands/create-notification.command.js';
import { HideNotificationsCommand } from '../commands/hide-notifications.command.js';
import { MarkNotificationsReadCommand } from '../commands/mark-notifications-read.command.js';
import { NotificationEnforcementMails } from '../mail/notification-enforcement-mails.js';
import { NotificationAppealMails } from '../mail/notification-appeal-mails.js';
import { NotificationMailDispatcherService } from '../mail/notification-mail-dispatcher.service.js';
import {
  NOTIFICATION_MAIL_SENDER,
  SesNotificationMailSender,
  StubNotificationMailSender,
  type NotificationMailSender,
} from '../mail/notification-mail-sender.js';
import { NotificationSubjectReaders } from '../mappers/notification-subject-readers.js';
import { NotificationOutboxDispatcherService } from '../outbox/notification-dispatcher.service.js';
import { NotificationQueryService } from '../queries/notification-query.service.js';
import { NotificationRealtimeGateway } from '../realtime/notification-realtime.gateway.js';
import { NotificationRealtimePublisher } from '../realtime/notification-realtime-publisher.js';

export const NOTIFICATIONS_APPLICATION_PROVIDERS: Provider[] = [
  NotificationsService,
  NotificationQueryService,
  MarkNotificationsReadCommand,
  HideNotificationsCommand,
  NotificationSubjectReaders,
  {
    provide: NOTIFICATION_SUBJECT_READERS,
    useExisting: NotificationSubjectReaders,
  },
];

export const NOTIFICATIONS_WRITER_PROVIDERS: Provider[] = [
  CreateNotificationCommand,
  CreateChatThreadNotificationCommand,
  {
    provide: NOTIFICATION_WRITER,
    useExisting: CreateNotificationCommand,
  },
  {
    provide: CHAT_THREAD_NOTIFICATION_WRITER,
    useExisting: CreateChatThreadNotificationCommand,
  },
];

export const NOTIFICATIONS_REALTIME_PROVIDERS: Provider[] = [
  // A synthetic account (deploy smoke, scheduled check) may connect; it receives only its own user room.
  ...registerRealtimeNamespace({
    namespace: NOTIFICATION_REALTIME_NAMESPACE,
    gateway: NotificationRealtimeGateway,
    allowSyntheticAccount: true,
  }),
  NotificationRealtimePublisher,
  NotificationOutboxDispatcherService,
  {
    provide: NOTIFICATION_REALTIME_PUBLISHER,
    useExisting: NotificationRealtimePublisher,
  },
];

export const NOTIFICATIONS_MAIL_PROVIDERS: Provider[] = [
  NotificationAppealMails,
  {
    provide: NOTIFICATION_APPEAL_MAILS,
    useExisting: NotificationAppealMails,
  },
  NotificationEnforcementMails,
  {
    provide: NOTIFICATION_ENFORCEMENT_MAILS,
    useExisting: NotificationEnforcementMails,
  },
  StubNotificationMailSender,
  SesNotificationMailSender,
  {
    provide: NOTIFICATION_MAIL_SENDER,
    inject: [emailConfig.KEY, StubNotificationMailSender, SesNotificationMailSender],
    useFactory: (
      settings: ConfigType<typeof emailConfig>,
      stub: StubNotificationMailSender,
      ses: SesNotificationMailSender,
    ): NotificationMailSender =>
      selectMailProvider<NotificationMailSender>(settings, { stub, ses }),
  },
  NotificationMailDispatcherService,
];

export const NOTIFICATIONS_PROVIDERS: Provider[] = [
  ...NOTIFICATIONS_APPLICATION_PROVIDERS,
  ...NOTIFICATIONS_WRITER_PROVIDERS,
  ...NOTIFICATIONS_REALTIME_PROVIDERS,
  ...NOTIFICATIONS_MAIL_PROVIDERS,
];
