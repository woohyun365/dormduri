import type { DomainMetricDefinition } from '../platform/observability/metrics/domain-metrics.port.js';

/**
 * One alert rule watches every in-process background job: the last success time and the
 * failure count per job (README.md). A sweep also reports them per task, so one failing task
 * is named. Job-specific outcome metrics stay with their owners.
 */
export const BACKGROUND_JOB_METRIC_DEFINITIONS = [
  {
    name: 'api_background_job_last_success_timestamp_seconds',
    kind: 'gauge',
    help: 'Unix time in seconds of the last successful scheduled run of an in-process background job.',
    labelNames: ['job'],
  },
  {
    name: 'api_background_job_failures_total',
    kind: 'counter',
    help: 'Total failed scheduled runs of an in-process background job.',
    labelNames: ['job'],
  },
  {
    name: 'api_background_job_task_last_success_timestamp_seconds',
    kind: 'gauge',
    help: 'Unix time in seconds of the last successful run of one task of a scheduled sweep.',
    labelNames: ['job', 'task'],
  },
  {
    name: 'api_background_job_task_failures_total',
    kind: 'counter',
    help: 'Total failed runs of one task of a scheduled sweep.',
    labelNames: ['job', 'task'],
  },
  {
    name: 'api_background_job_lock_held',
    kind: 'gauge',
    help: '1 while this API instance holds the background job lock and runs the scheduled jobs, 0 otherwise.',
    labelNames: [],
  },
] as const satisfies readonly DomainMetricDefinition[];
