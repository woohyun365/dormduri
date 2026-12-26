import { Module } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { DomainMetricDefinitionsModule } from '#platform/observability/metrics/domain-metric-definitions.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { BackgroundJobsModule } from '#platform/background-jobs/background-jobs.module.js';
import { RealtimeModule } from '#platform/realtime/realtime.module.js';
import { ReconsentCompletionPortModule } from '#compliance/legal/ports/reconsent-completion-port.module.js';
import authConfig from './config/auth.config.js';
import { AuthController } from './auth.controller.js';
import { AuthJourneyController } from './journey/auth-journey.controller.js';
import { AuthRealtimeTicketController } from './realtime-tickets/auth-realtime-ticket.controller.js';
import { RealtimeConnectionFailureController } from './realtime-tickets/realtime-connection-failure.controller.js';
import { AuthRecoveryEmailController } from './recovery-email/recovery-email.controller.js';
import {
  AUTH_EXPORTS,
  AUTH_LIFECYCLE_EXPORTS,
  AUTH_REGISTRATION_EXPORTS,
} from './composition/auth.exports.js';
import { AUTH_PROVIDERS } from './composition/auth.providers.js';
import { buildAuthThrottlerOptions } from './login-attempts/network-throttle/auth-throttle.options.js';
import { AUTH_METRIC_DEFINITIONS } from './observability/auth-metric.definitions.js';

@Module({
  imports: [
    PrismaModule,
    BackgroundJobsModule,
    RealtimeModule,
    ReconsentCompletionPortModule,
    DomainMetricDefinitionsModule.register('auth', AUTH_METRIC_DEFINITIONS),
    ThrottlerModule.forRootAsync({
      inject: [authConfig.KEY],
      useFactory: (config: ConfigType<typeof authConfig>) => buildAuthThrottlerOptions(config),
    }),
  ],
  controllers: [
    AuthController,
    AuthJourneyController,
    AuthRealtimeTicketController,
    AuthRecoveryEmailController,
    RealtimeConnectionFailureController,
  ],
  providers: AUTH_PROVIDERS,
  exports: [...AUTH_EXPORTS, ...AUTH_REGISTRATION_EXPORTS, ...AUTH_LIFECYCLE_EXPORTS],
})
export class AuthModule {}
