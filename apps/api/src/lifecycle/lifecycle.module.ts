import { Module } from '@nestjs/common';
import { userAccountDisposalTask } from '../account-lifecycle/retention/user-account-disposal.task.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthOperationsModule } from '../auth/operations/auth-operations.module.js';
import { BackgroundJobsModule } from '../background-jobs/background-jobs.module.js';
import { BookmarkModule } from '../bookmarks/bookmark.module.js';
import { ChatModule } from '../chat/chat.module.js';
import { LegalModule } from '../legal/legal.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { userNotificationDisposalTask } from '../notifications/retention/user-notification-disposal.task.js';
import { PrismaModule } from '../platform/database/prisma.module.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import { RetentionModule } from '../retention/retention.module.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
import { findAccountDeletionHoldSourcesTx } from '../account-lifecycle/account-deletion/account-deletion-hold-sources.query.js';
import { createSafetyHoldReleaseRequestTask } from '../social-safety/retention/safety-hold-release-request.task.js';
import { SAFETY_RECORD_DISPOSAL_TASKS } from '../social-safety/retention/safety-record-disposal.tasks.js';
import { userBlockDisposalTask } from '../social-safety/blocks/retention/user-block-disposal.task.js';
import { safetyRetentionRequestTask } from '../social-safety/retention/safety-retention-request.task.js';
import { SocialSafetyModule } from '../social-safety/social-safety.module.js';
import { SUPPORT_TICKET_DISPOSAL_TASKS } from '../support/retention/support-ticket-disposal.tasks.js';
import { SupportModule } from '../support/support.module.js';
import {
  LIFECYCLE_SWEEP_TASK_PROVIDERS,
  MatchLifecycleTransitionSweepTask,
  ChatThreadLifecycleSweepTask,
  MatchHistoryMaterializationSweepTask,
  SeasonParticipantBackfillSweepTask,
  SocialSafetyBookmarkCleanupSweepTask,
  SupportTicketAutoCloseSweepTask,
  LegalRevisionNoticeSweepTask,
} from './adapters/lifecycle-sweep-tasks.adapter.js';
import { buildRetentionSweepTasks } from './adapters/retention-sweep-tasks.adapter.js';
import { SeasonBoundaryScheduleAdapter } from './adapters/season-boundary-schedule.adapter.js';
import { AuthRetentionDisposalTasks } from '../auth/operations/cleanup/auth-retention-disposal.tasks.js';
import {
  RETENTION_SWEEP_PORT,
  type RetentionSweepPort,
} from '../retention/application/ports/retention-sweep.port.js';
import { DisabledSweepTasksReporter } from './disabled-sweep-tasks.reporter.js';
import { LifecycleSweepService } from './lifecycle-sweep.service.js';
import {
  LIFECYCLE_BOUNDARY_SCHEDULE,
  LIFECYCLE_SWEEP_TASKS,
  RETENTION_SWEEP_TASKS,
} from './lifecycle-sweep.tokens.js';
import { RetentionSweepScheduler } from './retention-sweep.scheduler.js';

@Module({
  imports: [
    PrismaModule,
    BackgroundJobsModule,
    AuthModule,
    AuthOperationsModule,
    BookmarkModule,
    ChatModule,
    LegalModule,
    MatchesModule,
    SeasonParticipantsModule,
    SocialSafetyModule,
    SupportModule,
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
        supportTicketAutoClose: SupportTicketAutoCloseSweepTask,
        legalRevisionNotice: LegalRevisionNoticeSweepTask,
      ) => [
        matchTransitions,
        threadTransitions,
        matchHistory,
        participantBackfill,
        socialSafetyBookmarkCleanup,
        supportTicketAutoClose,
        legalRevisionNotice,
      ],
      inject: [
        MatchLifecycleTransitionSweepTask,
        ChatThreadLifecycleSweepTask,
        MatchHistoryMaterializationSweepTask,
        SeasonParticipantBackfillSweepTask,
        SocialSafetyBookmarkCleanupSweepTask,
        SupportTicketAutoCloseSweepTask,
        LegalRevisionNoticeSweepTask,
      ],
    },
    {
      // Each data owner hands its disposal tasks over here; auth, support and social-safety read only the retention
      // contract. Holds are placed before they are released, so a report closed meanwhile is settled in one run.
      provide: RETENTION_SWEEP_TASKS,
      useFactory: (retentionSweep: RetentionSweepPort, authTasks: AuthRetentionDisposalTasks) =>
        buildRetentionSweepTasks(
          retentionSweep,
          [
            safetyRetentionRequestTask,
            createSafetyHoldReleaseRequestTask(findAccountDeletionHoldSourcesTx),
          ],
          [
            ...authTasks.all,
            ...SUPPORT_TICKET_DISPOSAL_TASKS,
            ...SAFETY_RECORD_DISPOSAL_TASKS,
            userBlockDisposalTask,
            userNotificationDisposalTask,
            // Last: an account row goes once the records above it that name the member are gone.
            userAccountDisposalTask,
          ],
        ),
      inject: [RETENTION_SWEEP_PORT, AuthRetentionDisposalTasks],
    },
    LifecycleSweepService,
    RetentionSweepScheduler,
    DisabledSweepTasksReporter,
  ],
  exports: [LifecycleSweepService, RetentionSweepScheduler],
})
export class LifecycleModule {}
