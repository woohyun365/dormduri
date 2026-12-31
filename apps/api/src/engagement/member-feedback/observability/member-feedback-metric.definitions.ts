import type { DomainMetricDefinition } from '#platform/observability/metrics/domain-metrics.port.js';

// Only what was lost: a number for a kept note would tell when it came in.
export const MEMBER_FEEDBACK_METRIC_DEFINITIONS = [
  {
    name: 'api_member_feedback_note_failures_total',
    kind: 'counter',
    help: 'Total withdrawal notes that could not be kept.',
    labelNames: [],
  },
] as const satisfies readonly DomainMetricDefinition[];
