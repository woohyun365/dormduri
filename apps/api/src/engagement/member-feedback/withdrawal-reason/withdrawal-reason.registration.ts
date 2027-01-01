import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Logger } from '@nestjs/common';
import { errorType } from '#platform/observability/logging/error-type.js';
import { AccountDeletionReasonRegistry } from '#user/account-lifecycle/ports/account-deletion-reason.port.js';
import { CountFeedbackAnswerCommand } from '../commands/count-feedback-answer.command.js';
import { KeepWithdrawalNoteCommand } from '../commands/keep-withdrawal-note.command.js';
import { MemberFeedbackMetricsService } from '../observability/member-feedback-metrics.service.js';
import { WithdrawalNoteCollection } from '../withdrawal-note/withdrawal-note-collection.service.js';

/** Counts the reason a member chose while withdrawing, or that they chose none, and keeps the note they wrote with it. */
@Injectable()
export class WithdrawalReasonRegistration {
  private readonly logger = new Logger(WithdrawalReasonRegistration.name);
  // The context of the app start: a note kept in it is in no trace or log line of the withdrawal it came with.
  private readonly outsideRequest = AsyncLocalStorage.snapshot();

  constructor(
    reasons: AccountDeletionReasonRegistry,
    answers: CountFeedbackAnswerCommand,
    private readonly notes: KeepWithdrawalNoteCommand,
    private readonly metrics: MemberFeedbackMetricsService,
    collection: WithdrawalNoteCollection,
  ) {
    reasons.register({
      collect: async ({ reason, note }) => {
        const periodId = await answers.execute({
          survey: 'WITHDRAWAL',
          question: 'REASON',
          choice: reason ?? 'NOT_CHOSEN',
        });
        if (note !== null) this.outsideRequest(() => void this.keepNote(periodId, note));
      },
      takesNote: () => collection.isOpen(),
    });
  }

  // Nobody waits for it, so it must not reject. Only a failure is reported: a line or a number for a kept note would tell
  // when it came in.
  private async keepNote(periodId: string, note: string): Promise<void> {
    try {
      await this.notes.execute({ periodId, note });
    } catch (error) {
      this.metrics.recordNoteFailure();
      this.logger.error(`withdrawal note was not kept: ${errorType(error)}`);
    }
  }
}
