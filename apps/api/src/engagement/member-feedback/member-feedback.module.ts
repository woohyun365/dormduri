import { Module } from '@nestjs/common';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { CountFeedbackAnswerCommand } from './commands/count-feedback-answer.command.js';
import { WithdrawalReasonRegistration } from './withdrawal-reason/withdrawal-reason.registration.js';

@Module({
  imports: [PrismaModule, AccountDeletionPortsModule],
  providers: [CountFeedbackAnswerCommand, WithdrawalReasonRegistration],
})
export class MemberFeedbackModule {}
