import { Module } from '@nestjs/common';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { DomainMetricDefinitionsModule } from '#platform/observability/metrics/domain-metric-definitions.module.js';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { CountFeedbackAnswerCommand } from './commands/count-feedback-answer.command.js';
import { KeepWithdrawalNoteCommand } from './commands/keep-withdrawal-note.command.js';
import { MEMBER_FEEDBACK_METRIC_DEFINITIONS } from './observability/member-feedback-metric.definitions.js';
import { MemberFeedbackMetricsService } from './observability/member-feedback-metrics.service.js';
import { WithdrawalNoteCollection } from './withdrawal-note/withdrawal-note-collection.service.js';
import { WithdrawalReasonRegistration } from './withdrawal-reason/withdrawal-reason.registration.js';

@Module({
  imports: [
    PrismaModule,
    AccountDeletionPortsModule,
    DomainMetricDefinitionsModule.register('member-feedback', MEMBER_FEEDBACK_METRIC_DEFINITIONS),
  ],
  providers: [
    CountFeedbackAnswerCommand,
    KeepWithdrawalNoteCommand,
    WithdrawalNoteCollection,
    MemberFeedbackMetricsService,
    WithdrawalReasonRegistration,
  ],
})
export class MemberFeedbackModule {}
