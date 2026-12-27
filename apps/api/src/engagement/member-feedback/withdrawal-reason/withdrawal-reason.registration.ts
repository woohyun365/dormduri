import { Injectable } from '@nestjs/common';
import { AccountDeletionReasonRegistry } from '#user/account-lifecycle/ports/account-deletion-reason.port.js';
import { CountFeedbackAnswerCommand } from '../commands/count-feedback-answer.command.js';

/** Counts the reason a member chose while withdrawing, or that they chose none. */
@Injectable()
export class WithdrawalReasonRegistration {
  constructor(reasons: AccountDeletionReasonRegistry, answers: CountFeedbackAnswerCommand) {
    reasons.register({
      countReason: (reason) =>
        answers.execute({
          survey: 'WITHDRAWAL',
          question: 'REASON',
          choice: reason ?? 'NOT_CHOSEN',
        }),
    });
  }
}
