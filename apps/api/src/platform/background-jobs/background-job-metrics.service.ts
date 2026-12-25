import { Inject, Injectable } from '@nestjs/common';
import type { BackgroundJobLock } from './background-job-lock.service.js';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../platform/observability/metrics/domain-metrics.port.js';

/** Bounded job label values; never user, thread or error text. */
export type BackgroundJobName =
  | 'lifecycle_sweep'
  | 'retention_sweep'
  | 'auth_mail_dispatcher'
  | 'notification_dispatcher'
  | 'notification_mail_dispatcher'
  | 'chat_realtime_dispatcher'
  | 'database_table_stats';

/**
 * `skipped`: the tick did no work on purpose (already running, publisher unbound).
 * `failed`: a step failed but the owner kept running and logged it itself (no throw).
 */
export type BackgroundJobTickOutcome = 'succeeded' | 'skipped' | 'failed';

@Injectable()
export class BackgroundJobMetricsService {
  constructor(
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics: DomainMetricsPort,
  ) {}

  recordSucceeded(job: BackgroundJobName, at: Date = new Date()): void {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({
        name: 'api_background_job_last_success_timestamp_seconds',
        labels: { job },
        value: Math.floor(at.getTime() / 1_000),
      }),
    );
  }

  recordFailed(job: BackgroundJobName): void {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_background_job_failures_total',
        labels: { job },
      }),
    );
  }

  /** `task` is a task name the code defines (a sweep task), never user, thread or error text. */
  recordTaskSucceeded(job: BackgroundJobName, task: string, at: Date = new Date()): void {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({
        name: 'api_background_job_task_last_success_timestamp_seconds',
        labels: { job, task },
        value: Math.floor(at.getTime() / 1_000),
      }),
    );
  }

  recordTaskFailed(job: BackgroundJobName, task: string): void {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_background_job_task_failures_total',
        labels: { job, task },
      }),
    );
  }
}

/**
 * Waits for scheduled work that shutdown should not cut off, up to `timeoutMs`. Returns
 * false when the limit passed first; the work itself is not cancelled.
 */
export async function drainBackgroundJob(
  work: Promise<unknown>,
  timeoutMs: number,
): Promise<boolean> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const drained = await Promise.race([
    work.then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => {
      timeout = setTimeout(() => resolve(false), timeoutMs);
    }),
  ]);
  clearTimeout(timeout);
  return drained;
}

/** `every-instance`: the job reads or serves this process only, so each API runs it without the lock. */
export type BackgroundJobScope = BackgroundJobLock | 'every-instance';

/**
 * Runs one scheduled tick, unless its lock is not ours, and records its outcome: success sets the last success time,
 * a thrown error or a `failed` outcome counts one failure (a thrown error is rethrown to
 * the caller's own log), a skipped tick records nothing. Without the metrics service
 * (unit wiring) it only runs the tick.
 */
export async function runBackgroundJobTick(
  metrics: BackgroundJobMetricsService | undefined,
  scope: BackgroundJobScope,
  job: BackgroundJobName,
  tick: () => Promise<BackgroundJobTickOutcome>,
): Promise<void> {
  if (scope !== 'every-instance' && !scope.canStart()) return;
  let outcome: BackgroundJobTickOutcome;
  try {
    const run = tick();
    if (scope !== 'every-instance') scope.track(run);
    outcome = await run;
  } catch (error) {
    metrics?.recordFailed(job);
    throw error;
  }
  if (outcome === 'succeeded') {
    metrics?.recordSucceeded(job);
  } else if (outcome === 'failed') {
    metrics?.recordFailed(job);
  }
}
