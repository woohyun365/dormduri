import {
  collectRetentionBacklogSnapshot,
  collectRetentionKeyVersionCounts,
  countOverdueHoldReviews,
} from './retention-backlog-snapshot.query.js';
import { buildRetentionOperationalAlerts } from './retention-alerts.js';
import type {
  RetentionMetric,
  RetentionMetricName,
  RetentionObservabilitySweepEmission,
  RetentionObservabilitySweepInput,
} from './retention-observability.types.js';

export async function buildRetentionSweepEmission(
  input: RetentionObservabilitySweepInput,
): Promise<RetentionObservabilitySweepEmission> {
  const [snapshot, keyVersions, overdueHoldReviews] = await Promise.all([
    collectRetentionBacklogSnapshot(input.prisma, input.now),
    collectRetentionKeyVersionCounts(input.prisma),
    countOverdueHoldReviews(input.prisma, input.now),
  ]);
  const observedAt = input.now.toISOString();
  const metrics: RetentionMetric[] = [
    metric('retention.archive.jobs.due', snapshot.archiveDueCount, observedAt),
    metric('retention.archive.jobs.manual_review', snapshot.archiveManualReviewCount, observedAt),
    metric(
      'retention.archive.jobs.retry_exhausted',
      snapshot.archiveRetryExhaustedCount,
      observedAt,
    ),
    metric('retention.key.unavailable', snapshot.keyUnavailableCount, observedAt),
    metric('retention.hold.review.overdue', overdueHoldReviews, observedAt),
  ];

  return {
    snapshot,
    keyVersions,
    metrics,
    alerts: buildRetentionOperationalAlerts(snapshot, observedAt),
  };
}

function metric(name: RetentionMetricName, value: number, observedAt: string): RetentionMetric {
  return { name, value, observedAt };
}
