import { disposeEndedSignupAttributions, disposeOldProductMetrics } from '@repo/database/sql';
import {
  ONE_YEAR_DAYS,
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import { formatKstDate, toDateColumn, toKstStartMs } from '#platform/time/kst-date.js';

const TOTALS_MS = THREE_YEARS_DAYS * RETENTION_DAY_MS;
const SOURCE_MS = ONE_YEAR_DAYS * RETENTION_DAY_MS;
const TOTALS_TASK = 'product-metrics';
const SOURCE_TASK = 'signup-attributions';

/** Deletes totals three years after the first day of the day or week they count (docs/policies/data-retention.md DR-R29). */
const productMetricsDisposalTask: RetentionDisposalTask = {
  name: TOTALS_TASK,

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeOldProductMetrics.Result>(
      disposeOldProductMetrics(new Date(now.getTime() - TOTALS_MS), limit, TOTALS_TASK, now),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const where = {
      startsOn: { lte: toDateColumn(formatKstDate(new Date(now.getTime() - TOTALS_MS))) },
    };
    const oldest = { where, _min: { startsOn: true } } as const;
    const found = [
      await tx.productMetricCount.aggregate(oldest),
      await tx.productMetricCohort.aggregate(oldest),
      await tx.productMetricPeriod.aggregate(oldest),
    ].flatMap(({ _min }) => (_min.startsOn ? [_min.startsOn.getTime()] : []));
    return found.length > 0
      ? new Date(toKstStartMs(new Date(Math.min(...found)).toISOString().slice(0, 10)) + TOTALS_MS)
      : null;
  },
};

/** Deletes a signup source one year after the signup, or at once when the member has withdrawn (DR-R30). */
const signupAttributionDisposalTask: RetentionDisposalTask = {
  name: SOURCE_TASK,

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeEndedSignupAttributions.Result>(
      disposeEndedSignupAttributions(new Date(now.getTime() - SOURCE_MS), limit, SOURCE_TASK, now),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const [expired, withdrawn] = [
      await tx.signupAttribution.findFirst({
        where: { createdAt: { lt: new Date(now.getTime() - SOURCE_MS) } },
        orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
        select: { createdAt: true },
      }),
      await tx.signupAttribution.findFirst({
        where: { user: { deletedAt: { not: null } } },
        orderBy: { user: { deletedAt: 'asc' } },
        select: { user: { select: { deletedAt: true } } },
      }),
    ];
    const dueAt = [
      ...(expired ? [expired.createdAt.getTime() + SOURCE_MS] : []),
      ...(withdrawn?.user.deletedAt ? [withdrawn.user.deletedAt.getTime()] : []),
    ];
    return dueAt.length > 0 ? new Date(Math.min(...dueAt)) : null;
  },
};

export const PRODUCT_METRICS_DISPOSAL_TASKS = [
  productMetricsDisposalTask,
  signupAttributionDisposalTask,
] as const;
