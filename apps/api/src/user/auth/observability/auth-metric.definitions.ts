import type { DomainMetricDefinition } from '#platform/observability/metrics/domain-metrics.port.js';

export const AUTH_METRIC_DEFINITIONS = [
  counter(
    'api_auth_credential_transitions_total',
    'Total auth credential transition outcomes after their owning transaction boundary.',
    ['operation', 'outcome'],
  ),
  counter(
    'api_auth_verification_operations_total',
    'Total auth verification request, verify, and grant outcomes by bounded purpose.',
    ['operation', 'outcome', 'scope'],
  ),
  counter('api_auth_mail_dispatch_total', 'Total terminal auth mail outbox dispatch outcomes.', [
    'outcome',
  ]),
  histogram(
    'api_auth_mail_send_duration_seconds',
    'Auth mail send duration seconds from start to provider answer or send limit by bounded outcome.',
    ['outcome'],
    [0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2, 3, 5],
  ),
  gauge(
    'api_auth_mail_outbox_lag_seconds',
    'How long the oldest auth mail outbox event, claimed or still waiting, has been due in seconds.',
  ),
  counter('api_auth_login_attempts_total', 'Total login command outcomes by bounded result.', [
    'outcome',
  ]),
  counter(
    'api_auth_login_throttle_total',
    'Total login network throttle rejections by bounded scope.',
    ['scope'],
  ),
  counter(
    'api_auth_member_throttle_total',
    'Total refused requests with a member session by bounded limit scope.',
    ['scope'],
  ),
  histogram(
    'api_auth_login_password_verify_duration_seconds',
    'Login password verification duration seconds by safe real or dummy target.',
    ['target'],
    [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  ),
  gauge(
    'api_auth_login_password_verify_in_flight',
    'Current login password verification operations by safe real or dummy target.',
    ['target'],
  ),
  counter(
    'api_auth_password_hash_admission_total',
    'Total process-local password hash admission outcomes by bounded operation.',
    ['operation', 'outcome'],
  ),
  histogram(
    'api_auth_password_hash_duration_seconds',
    'Password hash or verify duration seconds by bounded operation and target.',
    ['operation', 'target'],
    [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  ),
  gauge(
    'api_auth_password_hash_in_flight',
    'Current process-local Argon password operations by bounded operation.',
    ['operation'],
  ),
  counter(
    'api_auth_password_policy_rejected_total',
    'Total new-password policy rejections by bounded operation and reason.',
    ['operation', 'reason'],
  ),
  counter(
    'api_auth_session_renewals_total',
    'Total session renewal outcomes by bounded lifecycle result.',
    ['outcome'],
  ),
  counter(
    'api_auth_sensitive_mutations_total',
    'Total protected auth mutation outcomes by bounded operation.',
    ['operation', 'outcome'],
  ),
  // The product journey counter (D-PO7) is not an Auth operations metric: it leaves synthetic accounts out once the
  // account is known, and its flow, step and outcome values are the closed list in auth-journey-metrics.service.ts.
  counter(
    'api_auth_journey_steps_total',
    'Total signup, login and password change journey steps of members by bounded flow, step and outcome.',
    ['flow', 'step', 'outcome'],
  ),
] as const satisfies readonly DomainMetricDefinition[];

function counter(
  name: string,
  help: string,
  labelNames: DomainMetricDefinition['labelNames'] = [],
): DomainMetricDefinition {
  return { name, kind: 'counter', help, labelNames };
}

function gauge(
  name: string,
  help: string,
  labelNames: DomainMetricDefinition['labelNames'] = [],
): DomainMetricDefinition {
  return { name, kind: 'gauge', help, labelNames };
}

function histogram(
  name: string,
  help: string,
  labelNames: DomainMetricDefinition['labelNames'],
  buckets: readonly number[],
): DomainMetricDefinition {
  return { name, kind: 'histogram', help, labelNames, buckets };
}
