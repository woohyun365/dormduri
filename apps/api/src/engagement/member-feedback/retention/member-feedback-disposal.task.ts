import { disposeEndedMemberFeedback, disposeEndedMemberFeedbackNotes } from '@repo/database/sql';
import {
  ONE_YEAR_DAYS,
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import { formatKstDate, toDateColumn, toKstStartMs } from '#platform/time/kst-date.js';

const RETENTION_MS = THREE_YEARS_DAYS * RETENTION_DAY_MS;
const NOTE_RETENTION_MS = ONE_YEAR_DAYS * RETENTION_DAY_MS;
const TASK = 'member-feedback';
const NOTE_TASK = 'member-feedback-note';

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
    const oldest = await tx.memberFeedbackPeriod.findFirst({
      where: { endsOn: { lt: lastDayBefore(now, RETENTION_MS) } },
      orderBy: [{ endsOn: 'asc' }, { id: 'asc' }],
      select: { endsOn: true },
    });
    return oldest ? dueAt(oldest.endsOn, RETENTION_MS) : null;
  },
};

/** Deletes what members wrote one year after the last day of its period; the counts stay (data-retention.md DR-R31). */
export const memberFeedbackNoteDisposalTask: RetentionDisposalTask = {
  name: NOTE_TASK,

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeEndedMemberFeedbackNotes.Result>(
      disposeEndedMemberFeedbackNotes(
        new Date(now.getTime() - NOTE_RETENTION_MS),
        limit,
        NOTE_TASK,
        now,
      ),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const oldest = await tx.memberFeedbackPeriod.findFirst({
      where: { endsOn: { lt: lastDayBefore(now, NOTE_RETENTION_MS) }, notes: { some: {} } },
      orderBy: [{ endsOn: 'asc' }, { id: 'asc' }],
      select: { endsOn: true },
    });
    return oldest ? dueAt(oldest.endsOn, NOTE_RETENTION_MS) : null;
  },
};

function lastDayBefore(now: Date, retentionMs: number): Date {
  return toDateColumn(formatKstDate(new Date(now.getTime() - retentionMs)));
}

/** From the start of the day after the last one, once the retention has passed. */
function dueAt(endsOn: Date, retentionMs: number): Date {
  return new Date(toKstStartMs(endsOn.toISOString().slice(0, 10)) + RETENTION_DAY_MS + retentionMs);
}
