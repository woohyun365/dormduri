import { registerAs } from '@nestjs/config';
import { readNumberEnv } from '../../../config/environment/env.helpers.js';
import {
  AUTH_EXPIRED_SESSION_RETENTION_DAYS,
  AUTH_LOGIN_ATTEMPT_RETENTION_DAYS,
  AUTH_SECURITY_EVENT_RETENTION_DAYS,
  AUTH_VERIFICATION_CODE_RETENTION_DAYS,
  AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS,
} from '../../../retention/catalogue/retention-periods.js';

export const DEFAULT_AUTH_CLEANUP_BATCH_SIZE = 500;
// The retention periods come from the retention catalogue; the env keys below only override them.
export const DEFAULT_AUTH_EXPIRED_SESSION_RETENTION_DAYS = AUTH_EXPIRED_SESSION_RETENTION_DAYS;
export const DEFAULT_AUTH_VERIFICATION_CODE_RETENTION_DAYS = AUTH_VERIFICATION_CODE_RETENTION_DAYS;
export const DEFAULT_AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS =
  AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS;
export const DEFAULT_AUTH_LOGIN_ATTEMPT_RETENTION_DAYS = AUTH_LOGIN_ATTEMPT_RETENTION_DAYS;
export const DEFAULT_AUTH_SECURITY_EVENT_RETENTION_DAYS = AUTH_SECURITY_EVENT_RETENTION_DAYS;

export default registerAs('authOperations', () => ({
  cleanupBatchSize: readNumberEnv(
    process.env,
    'AUTH_CLEANUP_BATCH_SIZE',
    DEFAULT_AUTH_CLEANUP_BATCH_SIZE,
    { min: 1 },
  ),
  expiredSessionRetentionDays: readNumberEnv(
    process.env,
    'AUTH_EXPIRED_SESSION_RETENTION_DAYS',
    DEFAULT_AUTH_EXPIRED_SESSION_RETENTION_DAYS,
    { min: 1 },
  ),
  verificationCodeRetentionDays: readNumberEnv(
    process.env,
    'AUTH_VERIFICATION_CODE_RETENTION_DAYS',
    DEFAULT_AUTH_VERIFICATION_CODE_RETENTION_DAYS,
    { min: 1 },
  ),
  verificationRequestLogRetentionDays: readNumberEnv(
    process.env,
    'AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS',
    DEFAULT_AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS,
    { min: 1 },
  ),
  loginAttemptRetentionDays: readNumberEnv(
    process.env,
    'AUTH_LOGIN_ATTEMPT_RETENTION_DAYS',
    DEFAULT_AUTH_LOGIN_ATTEMPT_RETENTION_DAYS,
    { min: 1 },
  ),
  securityEventRetentionDays: readNumberEnv(
    process.env,
    'AUTH_SECURITY_EVENT_RETENTION_DAYS',
    DEFAULT_AUTH_SECURITY_EVENT_RETENTION_DAYS,
    { min: 1 },
  ),
}));
