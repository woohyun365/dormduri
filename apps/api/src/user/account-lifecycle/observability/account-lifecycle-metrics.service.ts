import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '#platform/observability/metrics/domain-metrics.port.js';

@Injectable()
export class AccountLifecycleMetricsService {
  constructor(
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
  ) {}

  recordDeletionReasonCountFailure() {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({ name: 'api_account_deletion_reason_count_failures_total' }),
    );
  }
}
