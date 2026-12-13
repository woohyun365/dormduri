import type { ManagedPrismaClient } from '../../platform/database/prisma.service.js';

export type RetentionMetricName =
  | 'retention.archive.jobs.due'
  | 'retention.archive.jobs.manual_review'
  | 'retention.archive.jobs.retry_exhausted'
  | 'retention.key.unavailable';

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

export interface RetentionObservabilitySweepInput {
  prisma: Pick<ManagedPrismaClient, 'archiveJob'>;
  now: Date;
  durationMs: number;
}

export interface RetentionObservabilitySweepEmission {
  metrics: RetentionMetric[];
  alerts: RetentionOperationalAlert[];
  snapshot: RetentionBacklogSnapshot;
}
