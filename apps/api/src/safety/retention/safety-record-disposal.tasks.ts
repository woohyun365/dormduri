import {
  disposeOldContentMeasures,
  disposeOldReportCases,
  disposeOldSanctions,
  findOldestDueReportCase,
  findOldestDueSanction,
} from '@repo/database/sql';
import {
  RETENTION_DAY_MS,
  SAFETY_RECORD_RETENTION_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import { OPEN_REPORT_STATUSES } from '../reports/policies/report-open-status.policy.js';

const RETENTION_MS = SAFETY_RECORD_RETENTION_DAYS * RETENTION_DAY_MS;
const cutoffAt = (now: Date) => new Date(now.getTime() - RETENTION_MS);

/** Closed reports, three years after they came in (docs/policies/data-retention.md #6). */
const reportCaseDisposalTask: RetentionDisposalTask = {
  name: 'report-case',

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeOldReportCases.Result>(
      disposeOldReportCases(cutoffAt(now), limit, this.name, now, [...OPEN_REPORT_STATUSES]),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const [row] = await tx.$queryRawTyped<findOldestDueReportCase.Result>(
      findOldestDueReportCase(cutoffAt(now), now, [...OPEN_REPORT_STATUSES]),
    );
    return row?.dueAt ?? null;
  },

  /** Reports past the three years that nobody closed: they stay, so an operator has to see them. */
  countClockNotStarted({ tx, now }) {
    return tx.reportCase.count({
      where: {
        createdAt: { lte: cutoffAt(now) },
        status: { in: [...OPEN_REPORT_STATUSES] },
      },
    });
  },
};

/** Sanctions, three years after they were made and not before they end (DR-R5). */
const sanctionDisposalTask: RetentionDisposalTask = {
  name: 'sanction',

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeOldSanctions.Result>(
      disposeOldSanctions(cutoffAt(now), limit, this.name, now),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const [row] = await tx.$queryRawTyped<findOldestDueSanction.Result>(
      findOldestDueSanction(cutoffAt(now), now),
    );
    return row?.dueAt ?? null;
  },
};

/** Content measures, three years after they were made (DR-R5). */
const contentMeasureDisposalTask: RetentionDisposalTask = {
  name: 'content-measure',

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeOldContentMeasures.Result>(
      disposeOldContentMeasures(cutoffAt(now), limit, this.name, now),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const oldest = await tx.contentMeasure.findFirst({
      where: { createdAt: { lte: cutoffAt(now) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { createdAt: true },
    });
    return oldest ? new Date(oldest.createdAt.getTime() + RETENTION_MS) : null;
  },
};

export const SAFETY_RECORD_DISPOSAL_TASKS: readonly RetentionDisposalTask[] = [
  reportCaseDisposalTask,
  sanctionDisposalTask,
  contentMeasureDisposalTask,
];
