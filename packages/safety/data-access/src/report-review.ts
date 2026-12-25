import type { Prisma } from '@repo/database/client';
import { OPEN_REPORT_STATUSES, type ReportResolution, type ReportStatus } from '@repo/safety-util';
import { SafetyStateError } from './safety-state-error.js';

export type ReportReviewClient = Pick<Prisma.TransactionClient, 'reportCase' | 'reportCaseEvent'>;

interface ReportStep {
  readonly reportCaseId: string;
  /** The admin audit row the caller wrote first in the same transaction. */
  readonly operatorAuditEventId: string;
  /** Database time of the caller's transaction. */
  readonly now: Date;
}

/** An operator starts to look at a report that nobody has looked at. */
export function startReportReview(tx: ReportReviewClient, step: ReportStep): Promise<void> {
  return moveReport(tx, step, ['SUBMITTED'], {
    status: { status: 'IN_REVIEW', reviewStartedAt: step.now },
    event: { eventType: 'REVIEW_STARTED' },
  });
}

/** An operator closes an open report. A report may be closed without a review start. */
export function resolveReport(
  tx: ReportReviewClient,
  step: ReportStep & { readonly resolution: ReportResolution },
): Promise<void> {
  const { resolution, now } = step;
  return moveReport(tx, step, OPEN_REPORT_STATUSES, {
    status: { status: 'RESOLVED', closedAt: now, resolution },
    event: { eventType: 'RESOLVED', metadata: { resolution } },
  });
}

/** The state it leaves is a condition of the write, so of two operators only one moves the report. */
async function moveReport(
  tx: ReportReviewClient,
  { reportCaseId, operatorAuditEventId, now }: ReportStep,
  from: readonly ReportStatus[],
  change: {
    readonly status: Prisma.ReportCaseUpdateManyMutationInput;
    readonly event: Pick<Prisma.ReportCaseEventCreateManyInput, 'eventType' | 'metadata'>;
  },
): Promise<void> {
  const { count } = await tx.reportCase.updateMany({
    where: { id: reportCaseId, status: { in: [...from] } },
    data: { ...change.status, updatedAt: now },
  });
  if (count !== 1) {
    const report = await tx.reportCase.findUnique({
      where: { id: reportCaseId },
      select: { id: true },
    });
    throw new SafetyStateError(report === null ? 'REPORT_NOT_FOUND' : 'REPORT_STATE_CHANGED');
  }
  // The backoffice role only appends events, so the write returns no row.
  await tx.reportCaseEvent.createMany({
    data: [
      {
        ...change.event,
        reportCaseId,
        actorType: 'OPERATOR',
        operatorAuditEventId,
        occurredAt: now,
        createdAt: now,
      },
    ],
  });
}
