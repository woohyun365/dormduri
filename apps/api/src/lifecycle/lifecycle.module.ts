import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthOperationsModule } from '../auth/operations/auth-operations.module.js';
import { BackgroundJobsModule } from '../background-jobs/background-jobs.module.js';
import { ChatModule } from '../chat/chat.module.js';
import { LegalModule } from '../legal/legal.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { PrismaModule } from '../platform/database/prisma.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { RetentionModule } from '../retention/retention.module.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
import { SocialSafetyModule } from '../social-safety/social-safety.module.js';
import {
  LIFECYCLE_SWEEP_TASK_PROVIDERS,
  MatchLifecycleTransitionSweepTask,
  ChatThreadLifecycleSweepTask,
  MatchHistoryMaterializationSweepTask,
  SeasonParticipantBackfillSweepTask,
  SocialSafetyBookmarkCleanupSweepTask,
  ThreadRetentionActivationSweepTask,
  ArchiveJobRetrySweepTask,
  RetainedIdentityDisposalSweepTask,
  RetentionReviewJobRetrySweepTask,
  RetentionAccessLogDisposalSweepTask,
  AuthOperationalCleanupSweepTask,
  LegalRevisionNoticeSweepTask,
} from './adapters/lifecycle-sweep-tasks.adapter.js';
import { SeasonBoundaryScheduleAdapter } from './adapters/season-boundary-schedule.adapter.js';
import { LifecycleSweepService } from './lifecycle-sweep.service.js';
import { LIFECYCLE_BOUNDARY_SCHEDULE, LIFECYCLE_SWEEP_TASKS } from './lifecycle-sweep.tokens.js';

@Module({
  imports: [
    PrismaModule,
    BackgroundJobsModule,
    AuthModule,
    AuthOperationsModule,
    ChatModule,
    LegalModule,
    MatchesModule,
    SeasonParticipantsModule,
    SocialSafetyModule,
    ProfilesModule,
    RetentionModule,
  ],
  providers: [
    SeasonBoundaryScheduleAdapter,
    ...LIFECYCLE_SWEEP_TASK_PROVIDERS,
    {
      provide: LIFECYCLE_BOUNDARY_SCHEDULE,
      useExisting: SeasonBoundaryScheduleAdapter,
    },
    {
      provide: LIFECYCLE_SWEEP_TASKS,
      useFactory: (
        matchTransitions: MatchLifecycleTransitionSweepTask,
        threadTransitions: ChatThreadLifecycleSweepTask,
        matchHistory: MatchHistoryMaterializationSweepTask,
        participantBackfill: SeasonParticipantBackfillSweepTask,
        socialSafetyBookmarkCleanup: SocialSafetyBookmarkCleanupSweepTask,
        threadRetentionActivation: ThreadRetentionActivationSweepTask,
        archiveJob: ArchiveJobRetrySweepTask,
        retainedIdentityDisposal: RetainedIdentityDisposalSweepTask,
        retentionReviewJob: RetentionReviewJobRetrySweepTask,
        retentionAccessLogDisposal: RetentionAccessLogDisposalSweepTask,
        authCleanup: AuthOperationalCleanupSweepTask,
        legalRevisionNotice: LegalRevisionNoticeSweepTask,
      ) => [
        matchTransitions,
        threadTransitions,
        matchHistory,
        participantBackfill,
        socialSafetyBookmarkCleanup,
        threadRetentionActivation,
        archiveJob,
        retainedIdentityDisposal,
        retentionReviewJob,
        retentionAccessLogDisposal,
        authCleanup,
        legalRevisionNotice,
      ],
      inject: [
        MatchLifecycleTransitionSweepTask,
        ChatThreadLifecycleSweepTask,
        MatchHistoryMaterializationSweepTask,
        SeasonParticipantBackfillSweepTask,
        SocialSafetyBookmarkCleanupSweepTask,
        ThreadRetentionActivationSweepTask,
        ArchiveJobRetrySweepTask,
        RetainedIdentityDisposalSweepTask,
        RetentionReviewJobRetrySweepTask,
        RetentionAccessLogDisposalSweepTask,
        AuthOperationalCleanupSweepTask,
        LegalRevisionNoticeSweepTask,
      ],
    },
    LifecycleSweepService,
  ],
  exports: [LifecycleSweepService],
})
export class LifecycleModule {}
