import { Module } from '@nestjs/common';
import { AccountDeletionHoldSourcesQuery } from '../account-lifecycle/account-deletion/account-deletion-hold-sources.query.js';
import { AccountDeletionService } from '../account-lifecycle/account-deletion/account-deletion.service.js';
import { createAccountDeletionRequestTask } from '../account-lifecycle/account-deletion/account-deletion-request.task.js';
import { AccountLifecycleModule } from '../account-lifecycle/account-lifecycle.module.js';
import { AccountDeletionPortsModule } from '../account-lifecycle/ports/account-deletion-ports.module.js';
import { AccountDeletionSeasonRegistry } from '../account-lifecycle/ports/account-deletion-season.port.js';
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
import { PrismaService } from '../platform/database/prisma.service.js';
import { ProfilesModule } from '../profiles/profiles.module.js';
import type { RetentionRequestTask } from '../retention/requests/retention-request-task.js';
import { RetentionModule } from '../retention/retention.module.js';
import { SeasonParticipantsService } from '../season-participants/application/season-participants.service.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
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

const RETENTION_REQUEST_TASKS = Symbol('RETENTION_REQUEST_TASKS');

@Module({
  imports: [
    PrismaModule,
    AccountLifecycleModule,
    AccountDeletionPortsModule,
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
      // What the backoffice left for the retention worker. Holds are placed before they are released, so a report closed
      // meanwhile is settled in one run, and a release reads the same sources as the withdrawal. The withdrawals
      // operators asked for come after both: they take the member out of the season first, and only this root reaches both.
      provide: RETENTION_REQUEST_TASKS,
      useFactory: (
        holdSources: AccountDeletionHoldSourcesQuery,
        prisma: PrismaService,
        seasonParticipants: SeasonParticipantsService,
        season: AccountDeletionSeasonRegistry,
        accountDeletion: AccountDeletionService,
      ) => [
        safetyRetentionRequestTask,
        createSafetyHoldReleaseRequestTask((tx, input) => holdSources.findHoldSourcesTx(tx, input)),
        createAccountDeletionRequestTask({ prisma, seasonParticipants, season, accountDeletion }),
      ],
      inject: [
        AccountDeletionHoldSourcesQuery,
        PrismaService,
        SeasonParticipantsService,
        AccountDeletionSeasonRegistry,
        AccountDeletionService,
      ],
    },
    {
      // Each data owner hands its disposal tasks over here; auth, support and social-safety read only the retention
      // contract.
      provide: RETENTION_SWEEP_TASKS,
      useFactory: (
        retentionSweep: RetentionSweepPort,
        authTasks: AuthRetentionDisposalTasks,
        requestTasks: RetentionRequestTask[],
      ) =>
        buildRetentionSweepTasks(retentionSweep, requestTasks, [
          ...authTasks.all,
          ...SUPPORT_TICKET_DISPOSAL_TASKS,
          ...SAFETY_RECORD_DISPOSAL_TASKS,
          userBlockDisposalTask,
          userNotificationDisposalTask,
          // Last: an account row goes once the records above it that name the member are gone.
          userAccountDisposalTask,
        ]),
      inject: [RETENTION_SWEEP_PORT, AuthRetentionDisposalTasks, RETENTION_REQUEST_TASKS],
    },
    LifecycleSweepService,
    RetentionSweepScheduler,
    DisabledSweepTasksReporter,
  ],
  exports: [LifecycleSweepService, RetentionSweepScheduler],
})
export class LifecycleModule {}
