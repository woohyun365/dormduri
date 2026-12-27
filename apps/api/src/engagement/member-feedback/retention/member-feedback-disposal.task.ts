import { disposeEndedMemberFeedback } from '@repo/database/sql';
import {
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import { formatKstDate, toDateColumn, toKstStartMs } from '#platform/time/kst-date.js';

const RETENTION_MS = THREE_YEARS_DAYS * RETENTION_DAY_MS;
const TASK = 'member-feedback';

/** Deletes feedback periods, with their counts, three years after their last day (docs/policies/data-retention.md DR-R28). */
export const memberFeedbackDisposalTask: RetentionDisposalTask = {
  name: TASK,

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeEndedMemberFeedback.Result>(
      disposeEndedMemberFeedback(new Date(now.getTime() - RETENTION_MS), limit, TASK, now),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const cutoff = toDateColumn(formatKstDate(new Date(now.getTime() - RETENTION_MS)));
    const oldest = await tx.memberFeedbackPeriod.findFirst({
      where: { endsOn: { lt: cutoff } },
      orderBy: [{ endsOn: 'asc' }, { id: 'asc' }],
      select: { endsOn: true },
    });
    // Due from the start of the day after the last one, three years later.
    return oldest
      ? new Date(
          toKstStartMs(oldest.endsOn.toISOString().slice(0, 10)) + RETENTION_DAY_MS + RETENTION_MS,
        )
      : null;
  },
};
