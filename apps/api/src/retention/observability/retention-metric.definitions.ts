import type { DomainMetricDefinition } from '../../platform/observability/metrics/domain-metrics.port.js';

export const RETENTION_METRIC_DEFINITIONS = [
  {
    name: 'api_retention_backlog_total',
    kind: 'gauge',
    help: 'Retention archive job, key, hold review and disposal task gauge by bounded target and state.',
    labelNames: ['target', 'state'],
  },
  {
    name: 'api_retention_sweep_duration_seconds',
    kind: 'histogram',
    help: 'Retention sweep duration seconds by target and outcome.',
    labelNames: ['target', 'outcome'],
    buckets: [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
  },
  {
    name: 'api_retention_task_disposed_total',
    kind: 'counter',
    help: 'Total rows a retention disposal task deleted, by catalogue task name.',
    labelNames: ['task'],
  },
  {
    name: 'api_retention_task_overdue_seconds',
    kind: 'gauge',
    help: 'Seconds since the deadline of the oldest row a retention disposal task has still to delete; 0 when none.',
    labelNames: ['task'],
  },
] as const satisfies readonly DomainMetricDefinition[];
