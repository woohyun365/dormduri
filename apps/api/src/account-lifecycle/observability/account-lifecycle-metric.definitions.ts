import type { DomainMetricDefinition } from '../../platform/observability/metrics/domain-metrics.port.js';

// Signup metrics recorded by account-lifecycle registration. The names keep the `api_auth_signup_` prefix
// that dashboards and alerts already read.
export const ACCOUNT_LIFECYCLE_METRIC_DEFINITIONS = [
  counter(
    'api_auth_signup_nickname_validation_total',
    'Total signup nickname validation outcomes by bounded result.',
    ['outcome'],
  ),
  counter(
    'api_auth_signup_final_admission_total',
    'Total final signup admission outcomes before password hashing.',
    ['outcome'],
  ),
  counter('api_auth_signup_password_hash_total', 'Total signup password hash lifecycle outcomes.', [
    'outcome',
  ]),
  histogram(
    'api_auth_signup_password_hash_duration_seconds',
    'Signup password hash duration seconds by bounded outcome.',
    ['outcome'],
    [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  ),
] as const satisfies readonly DomainMetricDefinition[];

function counter(
  name: string,
  help: string,
  labelNames: DomainMetricDefinition['labelNames'] = [],
): DomainMetricDefinition {
  return { name, kind: 'counter', help, labelNames };
}

function histogram(
  name: string,
  help: string,
  labelNames: DomainMetricDefinition['labelNames'],
  buckets: readonly number[],
): DomainMetricDefinition {
  return { name, kind: 'histogram', help, labelNames, buckets };
}
