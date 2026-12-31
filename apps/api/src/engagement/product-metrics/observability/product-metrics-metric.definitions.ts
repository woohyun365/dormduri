import type { DomainMetricDefinition } from '#platform/observability/metrics/domain-metrics.port.js';

// Whether counting works, not what was counted: the counts themselves are in the database.
export const PRODUCT_METRICS_METRIC_DEFINITIONS = [
  {
    name: 'api_entry_signal_total',
    kind: 'counter',
    help: 'Total entry signals by what became of them, the refused and the limited ones too.',
    labelNames: ['outcome'],
  },
  {
    name: 'api_signup_source_total',
    kind: 'counter',
    help: 'Total signups by what became of their source.',
    labelNames: ['outcome'],
  },
] as const satisfies readonly DomainMetricDefinition[];
