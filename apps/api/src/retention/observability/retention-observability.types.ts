import type { ManagedPrismaClient } from '../../platform/database/prisma.service.js';

export type RetentionMetricName =
  | 'retention.archive.jobs.due'
  | 'retention.archive.jobs.manual_review'
  | 'retention.archive.jobs.retry_exhausted'
  | 'retention.key.unavailable'
  | 'retention.hold.review.overdue';

export type RetentionOperationalAlertType =
  'RETENTION_ARCHIVE_MANUAL_REVIEW' | 'RETENTION_RETRY_EXHAUSTED' | 'RETENTION_KEY_UNAVAILABLE';

export interface RetentionMetric {
  name: RetentionMetricName;
  value: number;
  observedAt: string;
}

export interface RetentionOperationalAlert {
  type: RetentionOperationalAlertType;
  severity: 'warning' | 'critical';
  message: string;
  observedAt: string;
  count?: number;
}

export interface RetentionBacklogSnapshot {
  archiveDueCount: number;
  archiveManualReviewCount: number;
  archiveRetryExhaustedCount: number;
  keyUnavailableCount: number;
}

/** Rows that still hold a sealed payload, per key version (the backoffice keeps a private key until its count is 0). */
export interface RetentionKeyVersionCount {
  keyVersion: string;
  count: number;
}

export interface RetentionKeyVersionCounts {
  identity: RetentionKeyVersionCount[];
  vault: RetentionKeyVersionCount[];
}

export interface RetentionObservabilitySweepInput {
  prisma: Pick<
    ManagedPrismaClient,
    'archiveJob' | 'retainedIdentity' | 'retainedVaultObject' | 'retentionCase'
  >;
  now: Date;
  durationMs: number;
}

export interface RetentionObservabilitySweepEmission {
  metrics: RetentionMetric[];
  alerts: RetentionOperationalAlert[];
  snapshot: RetentionBacklogSnapshot;
  keyVersions: RetentionKeyVersionCounts;
}
