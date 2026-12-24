import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../../platform/observability/metrics/domain-metrics.port.js';
import { buildRetentionSweepEmission } from './retention-metrics.js';
import type {
  RetentionKeyVersionCount,
  RetentionMetric,
  RetentionMetricName,
  RetentionObservabilitySweepInput,
  RetentionOperationalAlert,
} from './retention-observability.types.js';

type KeyVersionGaugeTarget = 'identity_key_version' | 'vault_key_version';

@Injectable()
export class RetentionObservabilityService {
  private readonly logger = new Logger(RetentionObservabilityService.name);
  // The key versions each target reported in the last sweep. The metrics port cannot drop a series, so a version that
  // has no row left is set to 0 once instead of keeping its last count. After a restart this memory is empty; the
  // key rotation runbook reads a missing series after the last successful sweep as 0.
  private readonly reportedKeyVersions: Record<KeyVersionGaugeTarget, Set<string>> = {
    identity_key_version: new Set(),
    vault_key_version: new Set(),
  };

  constructor(
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
  ) {}

  async emitSweep(input: RetentionObservabilitySweepInput) {
    const emission = await buildRetentionSweepEmission(input);

    for (const metric of emission.metrics) {
      this.logger.log(toMetricLogPayload(metric));
      this.recordBacklogGauge(metric);
    }
    this.recordKeyVersionGauges('identity_key_version', emission.keyVersions.identity);
    this.recordKeyVersionGauges('vault_key_version', emission.keyVersions.vault);
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.observeHistogram({
        name: 'api_retention_sweep_duration_seconds',
        labels: { target: 'all', outcome: 'success' },
        value: Math.max(0, input.durationMs) / 1000,
      }),
    );

    for (const alert of emission.alerts) {
      const payload = toAlertLogPayload(alert);
      if (alert.severity === 'critical') {
        this.logger.error(payload);
      } else {
        this.logger.warn(payload);
      }
    }

    return emission;
  }

  /** Adds the rows a disposal task deleted in one run and sets how overdue its oldest due row is. */
  recordDisposalTaskRun(task: string, input: { disposedCount: number; overdueSeconds: number }) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) => {
      if (input.disposedCount > 0) {
        metrics.incrementCounter({
          name: 'api_retention_task_disposed_total',
          labels: { task },
          value: input.disposedCount,
        });
      }
      metrics.setGauge({
        name: 'api_retention_task_overdue_seconds',
        labels: { task },
        value: input.overdueSeconds,
      });
    });
  }

  /** Sets how many old rows of a disposal task have no basis time yet, so that no deadline reaches them. */
  recordClockNotStarted(task: string, count: number) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({
        name: 'api_retention_backlog_total',
        labels: { target: task, state: 'clock_not_started' },
        value: count,
      }),
    );
  }

  private recordKeyVersionGauges(
    target: KeyVersionGaugeTarget,
    counts: readonly RetentionKeyVersionCount[],
  ) {
    const current = new Map(counts.map(({ keyVersion, count }) => [keyVersion, count]));
    const values = new Map(current);
    for (const keyVersion of this.reportedKeyVersions[target]) {
      if (!current.has(keyVersion)) {
        values.set(keyVersion, 0);
      }
    }
    this.reportedKeyVersions[target] = new Set(current.keys());

    for (const [state, value] of values) {
      recordDomainMetricSafely(this.domainMetrics, (metrics) =>
        metrics.setGauge({
          name: 'api_retention_backlog_total',
          labels: { target, state },
          value,
        }),
      );
    }
  }

  private recordBacklogGauge(metric: RetentionMetric) {
    const { target, state } = BACKLOG_GAUGE_LABELS[metric.name];
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({
        name: 'api_retention_backlog_total',
        labels: { target, state },
        value: metric.value,
      }),
    );
  }
}

const BACKLOG_GAUGE_LABELS: Record<RetentionMetricName, { target: string; state: string }> = {
  'retention.archive.jobs.due': { target: 'archive_jobs', state: 'due' },
  'retention.archive.jobs.manual_review': { target: 'archive_jobs', state: 'manual_review' },
  'retention.archive.jobs.retry_exhausted': { target: 'archive_jobs', state: 'retry_exhausted' },
  'retention.key.unavailable': { target: 'key', state: 'unavailable' },
  'retention.hold.review.overdue': { target: 'hold_review', state: 'overdue' },
};

/** Seconds from `oldestDueAt` to `now`; 0 when nothing is due. */
export function retentionOverdueSeconds(oldestDueAt: Date | null, now: Date): number {
  if (!oldestDueAt) {
    return 0;
  }
  return Math.max(0, Math.floor((now.getTime() - oldestDueAt.getTime()) / 1000));
}

function toMetricLogPayload(metric: RetentionMetric) {
  return { event: 'retention.metric', ...metric };
}

function toAlertLogPayload(alert: RetentionOperationalAlert) {
  return { event: 'retention.alert', ...alert };
}
