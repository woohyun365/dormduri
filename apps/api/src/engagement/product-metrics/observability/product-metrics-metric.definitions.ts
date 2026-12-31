import type { DomainMetricDefinition } from '#platform/observability/metrics/domain-metrics.port.js';

// Whether counting works, not what was counted: the counts themselves are in the database.
export const PRODUCT_METRICS_METRIC_DEFINITIONS = [
  {
    name: 'api_entry_signal_total',
    kind: 'counter',
    help: 'Total accepted entry signals by what became of them.',
    labelNames: ['outcome'],
  },
  {
    name: 'api_signup_source_total',
    kind: 'counter',
    help: 'Total signups by what became of their source.',
    labelNames: ['outcome'],
  },
] as const satisfies readonly DomainMetricDefinition[];
