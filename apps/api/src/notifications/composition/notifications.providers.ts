import type { Provider } from '@nestjs/common';
import { registerRealtimeNamespace } from '../../realtime/namespaces/register-realtime-namespace.js';
import { NotificationsService } from '../application/notifications.service.js';
import { CHAT_THREAD_NOTIFICATION_WRITER } from '../application/ports/chat-thread-notification-writer.port.js';
import { NOTIFICATION_REALTIME_PUBLISHER } from '../application/ports/notification-realtime-publisher.port.js';
import { NOTIFICATION_WRITER } from '../application/ports/notification-writer.port.js';
import { CreateChatThreadNotificationCommand } from '../commands/create-chat-thread-notification.command.js';
import { CreateNotificationCommand } from '../commands/create-notification.command.js';
import { MaterializeProfileMismatchFeedbackCommand } from '../commands/materialize-profile-mismatch-feedback.command.js';
import { MaterializeReportOperatorAlertCommand } from '../commands/materialize-report-operator-alert.command.js';
import { CreateNotificationCampaignCommand } from '../campaigns/create-notification-campaign.command.js';
import { NotificationCampaignFanoutService } from '../campaigns/notification-campaign-fanout.service.js';
import { LoggerOperatorAlertSink } from '../operator-alerts/logger-operator-alert.sink.js';
import { OPERATOR_ALERT_SINK } from '../operator-alerts/operator-alert-sink.port.js';
import { NotificationOutboxDispatcherService } from '../outbox/notification-dispatcher.service.js';
import { NotificationQueryService } from '../queries/notification-query.service.js';
import { NOTIFICATION_REALTIME_NAMESPACE } from '../realtime/notification-realtime.constants.js';
import { NotificationRealtimeGateway } from '../realtime/notification-realtime.gateway.js';
import { NotificationRealtimePublisher } from '../realtime/notification-realtime-publisher.js';

export const NOTIFICATIONS_APPLICATION_PROVIDERS: Provider[] = [
  NotificationsService,
  NotificationQueryService,
];

export const NOTIFICATIONS_WRITER_PROVIDERS: Provider[] = [
  CreateNotificationCommand,
  CreateChatThreadNotificationCommand,
  MaterializeProfileMismatchFeedbackCommand,
  MaterializeReportOperatorAlertCommand,
  CreateNotificationCampaignCommand,
  NotificationCampaignFanoutService,
  LoggerOperatorAlertSink,
  {
    provide: NOTIFICATION_WRITER,
    useExisting: CreateNotificationCommand,
  },
  {
    provide: CHAT_THREAD_NOTIFICATION_WRITER,
    useExisting: CreateChatThreadNotificationCommand,
  },
  {
    provide: OPERATOR_ALERT_SINK,
    useExisting: LoggerOperatorAlertSink,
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

export const NOTIFICATIONS_PROVIDERS: Provider[] = [
  ...NOTIFICATIONS_APPLICATION_PROVIDERS,
  ...NOTIFICATIONS_WRITER_PROVIDERS,
  ...NOTIFICATIONS_REALTIME_PROVIDERS,
];
