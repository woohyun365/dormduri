import {
  deleteHiddenContent,
  findDueContentMeasures,
  type DueContentMeasure,
} from '@repo/safety-data-access';
import { toEnforcementNoticeId } from '@repo/safety-util';
import { OPEN_SUPPORT_TICKET_STATUSES } from '@repo/support-data-access';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import type { EnforcementJobReporter } from './enforcement-job-reporter.js';

export const DUE_CONTENT_DELETIONS_INTERVAL_MS = 60 * 60 * 1_000;
const BATCH_SIZE = 100;

/**
 * Deletes a hidden text for good once the time to appeal is over (docs/policies/incident-enforcement.md). One with an
 * open appeal waits for the answer and is looked at again in the next run. Each text is one transaction, and one that
 * fails leaves the others.
 */
export class DueContentDeletions {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly reporter: EnforcementJobReporter,
  ) {}

  runOnce(): Promise<void> {
    return this.reporter.run('content_deletion', async (attempt) => {
      const now = await this.prisma.databaseNow();
      let after: DueContentMeasure | null = null;
      for (;;) {
        const due: DueContentMeasure[] = await findDueContentMeasures(this.prisma, {
          now,
          after,
          limit: BATCH_SIZE,
        });
        for (const { id } of due) await attempt(() => this.deleteUnlessAppealed(id));
        after = due.at(-1) ?? null;
        if (due.length < BATCH_SIZE) return now;
      }
    });
  }

  /** Serializable: an appeal sent at the same moment and this deletion do not both succeed unseen. */
  private deleteUnlessAppealed(id: string): Promise<void> {
    return this.prisma.serializable(async (tx) => {
      if (await hasOpenAppeal(tx, id)) return;
      await deleteHiddenContent(tx, { id, now: await transactionNow(tx) });
    });
  }
}

async function hasOpenAppeal(tx: BackofficeTransaction, contentMeasureId: string) {
  const appeal = await tx.supportTicket.findFirst({
    where: {
      category: 'APPEAL',
      relatedEntityId: toEnforcementNoticeId({
        type: 'content-measure',
        recordId: contentMeasureId,
      }),
      status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] },
    },
    select: { id: true },
  });
  return appeal !== null;
}
