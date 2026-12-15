import type { DomainMetricDefinition } from '../../platform/observability/metrics/domain-metrics.port.js';

export const CHAT_REALTIME_METRIC_DEFINITIONS = [
  {
    name: 'api_chat_realtime_rejections_total',
    kind: 'counter',
    help: 'Total chat realtime request/socket rejections by bounded reason and scope.',
    labelNames: ['reason', 'scope'],
  },
  {
    name: 'api_chat_realtime_outbox_prune_total',
    kind: 'counter',
    help: 'Total chat realtime outbox prune outcomes.',
    labelNames: ['outcome'],
  },
] as const satisfies readonly DomainMetricDefinition[];
