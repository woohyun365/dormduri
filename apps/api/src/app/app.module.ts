import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from '#user/auth/auth.module.js';
import { BackgroundJobLockSessionModule } from '#platform/background-jobs/background-job-lock-session.module.js';
import { BookmarkModule } from '#matching/bookmarks/bookmark.module.js';
import { ChatModule } from '#matching/chat/chat.module.js';
import { DormitoriesModule } from '#matching/dormitories/dormitories.module.js';
import { HealthModule } from '#platform/health/health.module.js';
import { HomeDashboardModule } from '#matching/home/home-dashboard.module.js';
import { ProfilesModule } from '#user/profiles/profiles.module.js';
import { PublicProfilesModule } from '#matching/public-profiles/public-profiles.module.js';
import { RoommateSearchModule } from '#matching/roommate-search/roommate-search.module.js';
import { SeasonsModule } from '#matching/seasons/seasons.module.js';
import { AccountLifecycleModule } from '#user/account-lifecycle/account-lifecycle.module.js';
import { ApiExceptionFilter } from '#platform/http/api-exception.filter.js';
import { MatchesModule } from '#matching/matches/matches.module.js';
import { LifecycleModule } from './lifecycle/lifecycle.module.js';
import { LegalModule } from '#compliance/legal/legal.module.js';
import { SeasonParticipantsModule } from '#matching/season-participants/season-participants.module.js';
import { SocialSafetyModule } from '#safety/social-safety.module.js';
import { MemberFeedbackModule } from '#engagement/member-feedback/member-feedback.module.js';
import { ProductMetricsModule } from '#engagement/product-metrics/product-metrics.module.js';
import { SupportModule } from '#engagement/support/support.module.js';
import { API_CONFIG_MODULE_OPTIONS } from './config/composition/api-config.registry.js';
import { RequiredPortsCheckModule } from '#platform/composition/required-ports-check.module.js';
import { DatabaseTableStatsModule } from '#platform/database/database-table-stats.module.js';
import { ObservabilityModule } from '#platform/observability/observability.module.js';
import { NoticesModule } from '#engagement/notices/notices.module.js';
import { RealtimeClusterModule } from '#platform/realtime/realtime-cluster.module.js';
import { RealtimeConnectionLifetimeModule } from '#platform/realtime/lifetime/realtime-connection-lifetime.module.js';
import { RealtimeModule } from '#platform/realtime/realtime.module.js';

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
    MemberFeedbackModule,
    ProductMetricsModule,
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
