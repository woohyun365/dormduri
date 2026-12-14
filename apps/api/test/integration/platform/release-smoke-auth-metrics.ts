// The auth metrics that the release smoke and the restore drill require from a new API process
// (`infra/user-host/api/api-release-smoke.sh`). The integration test scrapes them; an operations
// test keeps this list equal to the script, so the integration shard does not read deploy files.
export const RELEASE_SMOKE_AUTH_METRICS = Object.freeze([
  'api_auth_verification_operations_total',
  'api_auth_credential_transitions_total',
  'api_auth_signup_nickname_validation_total',
  'api_auth_signup_final_admission_total',
  'api_auth_signup_password_hash_total',
  'api_auth_signup_password_hash_duration_seconds',
  'api_auth_sensitive_mutations_total',
  'api_auth_mail_dispatch_total',
  'api_auth_mail_outbox_lag_seconds',
] as const);
