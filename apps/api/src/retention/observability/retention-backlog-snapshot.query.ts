import { Prisma } from '@repo/database/client';
import type {
  RetentionBacklogSnapshot,
  RetentionKeyVersionCounts,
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

/**
 * Cases whose yearly review is due (data-retention.md, the section on legal holds, reports and disputes). A release
 * clears the review time, so this reads no hold.
 */
export async function countOverdueHoldReviews(
  prisma: RetentionObservabilitySweepInput['prisma'],
  now: Date,
): Promise<number> {
  return prisma.retentionCase.count({ where: { reviewDueAt: { lte: now } } });
}

/**
 * Rows with a sealed payload per key version: identity anchors by identifierKeyVersion, vault objects by keyVersion.
 * A version whose count reaches 0 has nothing left for its private key to open (data-retention.md DR-R24).
 */
export async function collectRetentionKeyVersionCounts(
  prisma: RetentionObservabilitySweepInput['prisma'],
): Promise<RetentionKeyVersionCounts> {
  const [identityRows, vaultRows] = await Promise.all([
    prisma.retainedIdentity.groupBy({
      by: ['identifierKeyVersion'],
      where: {
        identifierKeyVersion: { not: null },
        encryptedIdentifierPayload: { not: Prisma.DbNull },
      },
      _count: { _all: true },
    }),
    prisma.retainedVaultObject.groupBy({
      by: ['keyVersion'],
      where: { keyVersion: { not: null }, encryptedPayload: { not: Prisma.DbNull } },
      _count: { _all: true },
    }),
  ]);

  return {
    identity: identityRows.flatMap((row) =>
      row.identifierKeyVersion
        ? [{ keyVersion: row.identifierKeyVersion, count: row._count._all }]
        : [],
    ),
    vault: vaultRows.flatMap((row) =>
      row.keyVersion ? [{ keyVersion: row.keyVersion, count: row._count._all }] : [],
    ),
  };
}
