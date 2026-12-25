import { Module } from '@nestjs/common';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { RetentionModule } from '#compliance/retention/retention.module.js';
import { ChatRetentionTargetRegistration } from './retention/chat-retention-targets.js';
import { MessageEnforcementHoldSourceRegistration } from './retention/message-enforcement-hold-source.registration.js';
import { AuthModule } from '#user/auth/auth.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { DomainMetricDefinitionsModule } from '#platform/observability/metrics/domain-metric-definitions.module.js';
import { NotificationsModule } from '#engagement/notifications/notifications.module.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
import { SeasonsModule } from '../seasons/seasons.module.js';
import { ChatController } from './chat.controller.js';
import { CHAT_EXPORTS } from './composition/chat.exports.js';
import { CHAT_PROVIDERS } from './composition/chat.providers.js';
import { ChatLifecycleModule } from './lifecycle/chat-lifecycle.module.js';
import { CHAT_REALTIME_METRIC_DEFINITIONS } from './realtime/chat-realtime-metric.definitions.js';

@Module({
  imports: [
    PrismaModule,
    DomainMetricDefinitionsModule.register('chat/realtime', CHAT_REALTIME_METRIC_DEFINITIONS),
    SeasonsModule,
    SeasonParticipantsModule,
    AuthModule,
    NotificationsModule,
    ChatLifecycleModule,
    RetentionModule,
    AccountDeletionPortsModule,
  ],
  controllers: [ChatController],
  providers: [
    ...CHAT_PROVIDERS,
    ChatRetentionTargetRegistration,
    MessageEnforcementHoldSourceRegistration,
  ],
  exports: CHAT_EXPORTS,
})
export class ChatModule {}
