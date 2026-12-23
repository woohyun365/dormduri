import type { DomainMetricDefinition } from '../../platform/observability/metrics/domain-metrics.port.js';

export const NOTIFICATION_MAIL_DISPATCH_METRIC = 'api_notification_mail_dispatch_total';

/**
 * `accepted`: the provider took the mail. `skipped`: the member turned mail off, withdrew, or the ticket or notification is
 * gone. `failed`: a try failed and waits for the next. `abandoned`: the tries ran out and the mail is dropped.
 */
export type NotificationMailOutcome = 'accepted' | 'skipped' | 'failed' | 'abandoned';

export const NOTIFICATION_METRIC_DEFINITIONS = [
  {
    name: NOTIFICATION_MAIL_DISPATCH_METRIC,
    kind: 'counter',
    help: 'Total notification mail dispatch outcomes.',
    labelNames: ['outcome'],
  },
] as const satisfies readonly DomainMetricDefinition[];
