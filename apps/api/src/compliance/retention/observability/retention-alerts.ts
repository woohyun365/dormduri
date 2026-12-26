import type {
  RetentionBacklogSnapshot,
  RetentionOperationalAlert,
} from './retention-observability.types.js';

export function buildRetentionOperationalAlerts(
  snapshot: RetentionBacklogSnapshot,
  observedAt: string,
): RetentionOperationalAlert[] {
  const alerts: RetentionOperationalAlert[] = [];

  if (snapshot.archiveManualReviewCount > 0) {
    alerts.push({
      type: 'RETENTION_ARCHIVE_MANUAL_REVIEW',
      severity: 'warning',
      message: 'Archive jobs require manual retention review.',
      observedAt,
      count: snapshot.archiveManualReviewCount,
    });
  }

  if (snapshot.archiveRetryExhaustedCount > 0) {
    alerts.push({
      type: 'RETENTION_RETRY_EXHAUSTED',
      severity: 'critical',
      message: 'Retention archive retry budget is exhausted.',
      observedAt,
      count: snapshot.archiveRetryExhaustedCount,
    });
  }

  if (snapshot.keyUnavailableCount > 0) {
    alerts.push({
      type: 'RETENTION_KEY_UNAVAILABLE',
      severity: 'critical',
      message: 'Retention encryption/decryption key is unavailable.',
      observedAt,
      count: snapshot.keyUnavailableCount,
    });
  }

  return alerts;
}
