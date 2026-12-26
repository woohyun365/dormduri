import { Module } from '@nestjs/common';
import { AuthModule } from '#user/auth/auth.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { DomainMetricDefinitionsModule } from '#platform/observability/metrics/domain-metric-definitions.module.js';
import { BackgroundJobsModule } from '#platform/background-jobs/background-jobs.module.js';
import { RealtimeClusterModule } from '#platform/realtime/realtime-cluster.module.js';
import { RealtimeModule } from '#platform/realtime/realtime.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NOTIFICATIONS_EXPORTS } from './composition/notifications.exports.js';
import { NOTIFICATIONS_PROVIDERS } from './composition/notifications.providers.js';
import { NOTIFICATION_METRIC_DEFINITIONS } from './observability/notification-metric.definitions.js';

@Module({
  imports: [
    PrismaModule,
    DomainMetricDefinitionsModule.register('notifications', NOTIFICATION_METRIC_DEFINITIONS),
    BackgroundJobsModule,
    AuthModule,
    RealtimeModule,
    RealtimeClusterModule,
  ],
  controllers: [NotificationsController],
  providers: NOTIFICATIONS_PROVIDERS,
  exports: NOTIFICATIONS_EXPORTS,
})
export class NotificationsModule {}
