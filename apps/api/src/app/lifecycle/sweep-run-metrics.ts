import type {
  BackgroundJobMetricsService,
  BackgroundJobName,
} from '#platform/background-jobs/background-job-metrics.service.js';
import type { SweepRunResult } from './sweep-task-runner.js';

/**
 * Records one scheduled run: each finished task sets its last success time, each failed task counts one
 * failure, and the run succeeds only when no task failed. A turned-off or deferred task records nothing.
 */
export function recordSweepRunMetrics<TResults extends object>(
  metrics: BackgroundJobMetricsService | undefined,
  job: Extract<BackgroundJobName, 'lifecycle_sweep' | 'retention_sweep'>,
  result: SweepRunResult<TResults>,
): void {
  if (!metrics) {
    return;
  }

  for (const task of Object.keys(result.results)) {
    metrics.recordTaskSucceeded(job, task);
  }
  for (const task of result.failedTasks) {
    metrics.recordTaskFailed(job, task);
  }

  if (result.failedTasks.length === 0) {
    metrics.recordSucceeded(job);
  } else {
    metrics.recordFailed(job);
  }
}
