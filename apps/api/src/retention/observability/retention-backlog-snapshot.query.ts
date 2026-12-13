import type {
  RetentionBacklogSnapshot,
  RetentionObservabilitySweepInput,
} from './retention-observability.types.js';

// Archive jobs only. How overdue each disposal task is comes from that task's own deadline query, so no count
// here walks hold relations.
export async function collectRetentionBacklogSnapshot(
  prisma: RetentionObservabilitySweepInput['prisma'],
  now: Date,
): Promise<RetentionBacklogSnapshot> {
  const [archiveDueCount, archiveManualReviewRows] = await Promise.all([
    prisma.archiveJob.count({
      where: {
        status: { in: ['PENDING', 'RETRY_SCHEDULED'] },
        nextRunAt: { lte: now },
      },
    }),
    prisma.archiveJob.findMany({
      where: {
        OR: [{ status: 'FAILED_MANUAL_REVIEW' }, { manualReviewRequired: true }],
      },
      select: { attemptCount: true, maxAttempts: true, lastErrorCode: true },
    }),
  ]);

  return {
    archiveDueCount,
    archiveManualReviewCount: archiveManualReviewRows.length,
    archiveRetryExhaustedCount: archiveManualReviewRows.filter(isRetryExhausted).length,
    keyUnavailableCount: archiveManualReviewRows.filter(hasKeyUnavailableError).length,
  };
}

function isRetryExhausted(row: { attemptCount: number; maxAttempts: number }) {
  return row.attemptCount >= row.maxAttempts;
}

function hasKeyUnavailableError(row: { lastErrorCode: string | null }) {
  return row.lastErrorCode?.includes('KEY_UNAVAILABLE') ?? false;
}
