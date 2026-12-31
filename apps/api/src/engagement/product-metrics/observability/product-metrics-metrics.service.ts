import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '#platform/observability/metrics/domain-metrics.port.js';

/** `not_counting`: the privacy policy in effect does not let the service count. */
export type CollectionOutcome = 'counted' | 'not_counting' | 'failed';

@Injectable()
export class ProductMetricsMetricsService {
  constructor(
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
  ) {}

  recordEntrySignal(outcome: CollectionOutcome) {
    this.increment('api_entry_signal_total', outcome);
  }

  recordSignupSource(outcome: CollectionOutcome) {
    this.increment('api_signup_source_total', outcome);
  }

  private increment(name: string, outcome: CollectionOutcome) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({ name, labels: { outcome } }),
    );
  }
}
