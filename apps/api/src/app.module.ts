import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module.js';
import { BackgroundJobLockSessionModule } from './background-jobs/background-job-lock-session.module.js';
import { BookmarkModule } from './bookmarks/bookmark.module.js';
import { ChatModule } from './chat/chat.module.js';
import { DormitoriesModule } from './dormitories/dormitories.module.js';
import { HealthModule } from './health/health.module.js';
import { HomeDashboardModule } from './home-dashboard/home-dashboard.module.js';
import { ProfilesModule } from './profiles/profiles.module.js';
import { PublicProfilesModule } from './public-profiles/public-profiles.module.js';
import { RoommateSearchModule } from './roommate-search/roommate-search.module.js';
import { SeasonsModule } from './seasons/seasons.module.js';
import { AccountLifecycleModule } from './account-lifecycle/account-lifecycle.module.js';
import { ApiExceptionFilter } from './platform/http/api-exception.filter.js';
import { MatchesModule } from './matches/matches.module.js';
import { LifecycleModule } from './lifecycle/lifecycle.module.js';
import { LegalModule } from './legal/legal.module.js';
import { SeasonParticipantsModule } from './season-participants/season-participants.module.js';
import { SocialSafetyModule } from './social-safety/social-safety.module.js';
import { SupportModule } from './support/support.module.js';
import { API_CONFIG_MODULE_OPTIONS } from './config/composition/api-config.registry.js';
import { RequiredPortsCheckModule } from './platform/composition/required-ports-check.module.js';
import { DatabaseTableStatsModule } from './platform/database/database-table-stats.module.js';
import { ObservabilityModule } from './platform/observability/observability.module.js';
import { NoticesModule } from './notices/notices.module.js';
import { RealtimeClusterModule } from './realtime/realtime-cluster.module.js';
import { RealtimeConnectionLifetimeModule } from './realtime/lifetime/realtime-connection-lifetime.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';

@Module({
  imports: [
    ConfigModule.forRoot(API_CONFIG_MODULE_OPTIONS),
    ScheduleModule.forRoot(),
    ObservabilityModule,
    RequiredPortsCheckModule,
    DatabaseTableStatsModule,
    RealtimeModule,
    RealtimeClusterModule,
    BackgroundJobLockSessionModule,
    AuthModule,
    BookmarkModule,
    ChatModule,
    DormitoriesModule,
    HealthModule,
    HomeDashboardModule,
    SeasonsModule,
    SeasonParticipantsModule,
    AccountLifecycleModule,
    ProfilesModule,
    PublicProfilesModule,
    RoommateSearchModule,
    MatchesModule,
    LifecycleModule,
    LegalModule,
    SocialSafetyModule,
    SupportModule,
    NoticesModule,
    // Closes open connections when their session ends; auth binds the judgment.
    RealtimeConnectionLifetimeModule.register({ imports: [AuthModule] }),
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
})
export class AppModule {}
