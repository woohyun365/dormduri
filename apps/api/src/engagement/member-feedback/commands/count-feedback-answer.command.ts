import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { PrismaService } from '#platform/database/prisma.service.js';
import { formatKstDate, toDateColumn } from '#platform/time/kst-date.js';
import { resolveFeedbackPeriod } from '../policies/feedback-period.policy.js';

export interface FeedbackAnswer {
  readonly survey: string;
  readonly question: string;
  readonly choice: string;
}

/** Adds one answer to the count of its period. Neither who answered nor when is kept (data-retention.md DR-R28). */
@Injectable()
export class CountFeedbackAnswerCommand {
  constructor(private readonly prisma: PrismaService) {}

  /** Answers with the id of the period the answer is counted in. */
  async execute({ survey, question, choice }: FeedbackAnswer): Promise<string> {
    const now = await this.prisma.getDatabaseNow();
    return this.prisma.runSerializableTransaction(async (tx) => {
      const periodId = await this.preparePeriodTx(tx, { survey, question, now });
      await tx.memberFeedbackCount.upsert({
        where: { periodId_choice: { periodId, choice } },
        create: { periodId, choice, count: 1 },
        update: { count: { increment: 1 } },
        select: { periodId: true },
      });
      return periodId;
    });
  }

  private async preparePeriodTx(
    tx: Prisma.TransactionClient,
    input: { survey: string; question: string; now: Date },
  ): Promise<string> {
    const { survey, question } = input;
    const latest = await tx.memberFeedbackPeriod.findFirst({
      where: { survey, question },
      orderBy: { startsOn: 'desc' },
      select: { id: true, endsOn: true, counts: { select: { count: true } } },
    });
    const period = resolveFeedbackPeriod(
      formatKstDate(input.now),
      latest && {
        endsOn: latest.endsOn.toISOString().slice(0, 10),
        answers: latest.counts.reduce((sum, { count }) => sum + count, 0),
      },
    );
    if (latest && period.kind === 'current') {
      return latest.id;
    }
    if (latest && period.kind === 'extend') {
      await tx.memberFeedbackPeriod.updateMany({
        where: { id: latest.id },
        data: { endsOn: toDateColumn(period.endsOn) },
      });
      return latest.id;
    }
    if (period.kind !== 'new') {
      throw new Error('[MemberFeedback] a period to go on with needs a latest period');
    }
    // The first two answers of a month can come at once: the second insert conflicts and its transaction runs again.
    const startsOn = toDateColumn(period.startsOn);
    await tx.memberFeedbackPeriod.createMany({
      data: [{ survey, question, startsOn, endsOn: toDateColumn(period.endsOn) }],
      skipDuplicates: true,
    });
    const created = await tx.memberFeedbackPeriod.findUniqueOrThrow({
      where: { survey_question_startsOn: { survey, question, startsOn } },
      select: { id: true },
    });
    return created.id;
  }
}
