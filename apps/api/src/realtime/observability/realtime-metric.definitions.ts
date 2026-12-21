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
    name: 'api_realtime_client_connection_failures_total',
    kind: 'counter',
    help: 'Total realtime connection failures browsers reported, by reason.',
    labelNames: ['reason'],
  },
  {
    name: 'api_realtime_connection_closes_total',
    kind: 'counter',
    help: 'Total open realtime connections the server closed because the session behind them ended, by reason.',
    labelNames: ['reason'],
  },
  {
    name: 'api_realtime_connection_judgment_duration_seconds',
    kind: 'histogram',
    help: 'Duration of the judgments a signal, a new connection or an expiry started, by outcome (success, partial, failure).',
    labelNames: ['outcome'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  },
  {
    name: 'api_realtime_connection_recheck_duration_seconds',
    kind: 'histogram',
    help: 'Duration of the rechecks of every open realtime connection of an instance by outcome (success, partial, failure).',
    labelNames: ['outcome'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  },
  {
    name: 'api_realtime_listen_connected',
    kind: 'gauge',
    help: 'Whether the platform LISTEN connection of this instance is up (1) or reconnecting (0).',
    labelNames: [],
  },
  {
    name: 'api_realtime_listen_connection_losses_total',
    kind: 'counter',
    help: 'Total losses of the platform LISTEN connection (error or end) that started a reconnect.',
    labelNames: [],
  },
  {
    name: 'api_realtime_adapter_message_rejections_total',
    kind: 'counter',
    help: 'Total Socket.IO adapter messages dropped because they did not open with the adapter message key, by source.',
    labelNames: ['source'],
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
