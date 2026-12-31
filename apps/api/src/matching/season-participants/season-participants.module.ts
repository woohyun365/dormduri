import { Module } from '@nestjs/common';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { RetentionModule } from '#compliance/retention/retention.module.js';
import { SeasonCohortRegistration } from './metrics/season-cohort.registration.js';
import { SeasonParticipantRetentionTargetRegistration } from './retention/season-participant-retention-targets.js';
import { AuthModule } from '#user/auth/auth.module.js';
import { ChatLifecycleModule } from '../chat/lifecycle/chat-lifecycle.module.js';
import { DormitoriesModule } from '../dormitories/dormitories.module.js';
import { MatchLifecycleModule } from '../matches/lifecycle/match-lifecycle.module.js';
import { ModerationModule } from '#moderation/moderation.module.js';
import { MetricSourcePortsModule } from '#engagement/product-metrics/ports/metric-source-ports.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { ProfileSeasonPortsModule } from '#user/profiles/ports/profile-season-ports.module.js';
import { SeasonsModule } from '../seasons/seasons.module.js';
import { SEASON_PARTICIPANTS_EXPORTS } from './composition/season-participants.exports.js';
import { SEASON_PARTICIPANTS_PROVIDERS } from './composition/season-participants.providers.js';
import {
  CurrentSeasonParticipationController,
  CurrentSeasonProfileController,
  PreviousSeasonProfileController,
  SeasonProfileHistoryController,
} from './current-season-participation.controller.js';

@Module({
  imports: [
    PrismaModule,
    MetricSourcePortsModule,
    SeasonsModule,
    DormitoriesModule,
    AuthModule,
    ChatLifecycleModule,
    MatchLifecycleModule,
    ModerationModule,
    ProfileSeasonPortsModule,
    RetentionModule,
    AccountDeletionPortsModule,
  ],
  controllers: [
    CurrentSeasonProfileController,
    PreviousSeasonProfileController,
    SeasonProfileHistoryController,
    CurrentSeasonParticipationController,
  ],
  providers: [
    ...SEASON_PARTICIPANTS_PROVIDERS,
    SeasonParticipantRetentionTargetRegistration,
    SeasonCohortRegistration,
  ],
  exports: SEASON_PARTICIPANTS_EXPORTS,
})
export class SeasonParticipantsModule {}
