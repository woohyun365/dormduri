import type { DomainMetricDefinition } from '../../platform/observability/metrics/domain-metrics.port.js';

export const REALTIME_METRIC_DEFINITIONS = [
  {
    name: 'api_realtime_connected_sockets',
    kind: 'gauge',
    help: 'Current connected realtime sockets across namespaces.',
    labelNames: [],
  },
  {
    name: 'api_realtime_connections_total',
    kind: 'counter',
    help: 'Total accepted realtime socket connections.',
    labelNames: [],
  },
  {
    name: 'api_realtime_rejections_total',
    kind: 'counter',
    help: 'Total realtime handshake/connection rejections by namespace, bounded reason and scope.',
    labelNames: ['namespace', 'reason', 'scope'],
  },
  {
    name: 'api_realtime_dispatch_batches_total',
    kind: 'counter',
    help: 'Total realtime outbox dispatcher batches by dispatcher and outcome.',
    labelNames: ['dispatcher', 'outcome'],
  },
  {
    name: 'api_realtime_dispatch_oldest_claimed_outbox_lag_seconds',
    kind: 'gauge',
    help: 'Oldest claimed realtime outbox lag in seconds by dispatcher.',
    labelNames: ['dispatcher'],
  },
  {
    name: 'api_realtime_publish_failures_total',
    kind: 'counter',
    help: 'Total realtime publish failures by dispatcher.',
    labelNames: ['dispatcher'],
  },
] as const satisfies readonly DomainMetricDefinition[];
