import { registerAs } from '@nestjs/config';
import { readBooleanEnv, readNumberEnv } from '#platform/config/environment/env.helpers.js';

const nodeEnv = process.env.NODE_ENV?.trim() || 'development';

export const DEFAULT_NOTIFICATION_DISPATCHER_ENABLED = nodeEnv !== 'test';
/** The safety net behind the database signal; the stalled job alert fires at three of these intervals (60 seconds). */
export const DEFAULT_NOTIFICATION_DISPATCHER_INTERVAL_MS = 20_000;
export const DEFAULT_NOTIFICATION_DISPATCHER_BATCH_SIZE = 50;
export const DEFAULT_NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS = 30_000;
export const DEFAULT_NOTIFICATION_DISPATCHER_RETRY_BASE_MS = 1_000;
export const DEFAULT_NOTIFICATION_DISPATCHER_RETRY_MAX_MS = 60_000;

export function createNotificationDispatcherSettings(env: NodeJS.ProcessEnv = process.env) {
  return Object.freeze({
    dispatcherEnabled: readBooleanEnv(
      env,
      'NOTIFICATION_DISPATCHER_ENABLED',
      DEFAULT_NOTIFICATION_DISPATCHER_ENABLED,
    ),
    dispatcherIntervalMs: readNumberEnv(
      env,
      'NOTIFICATION_DISPATCHER_INTERVAL_MS',
      DEFAULT_NOTIFICATION_DISPATCHER_INTERVAL_MS,
      { min: 100 },
    ),
    dispatcherBatchSize: readNumberEnv(
      env,
      'NOTIFICATION_DISPATCHER_BATCH_SIZE',
      DEFAULT_NOTIFICATION_DISPATCHER_BATCH_SIZE,
      { min: 1 },
    ),
    dispatcherClaimLeaseMs: readNumberEnv(
      env,
      'NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS',
      DEFAULT_NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS,
      { min: 1_000 },
    ),
    dispatcherRetryBaseMs: readNumberEnv(
      env,
      'NOTIFICATION_DISPATCHER_RETRY_BASE_MS',
      DEFAULT_NOTIFICATION_DISPATCHER_RETRY_BASE_MS,
      { min: 100 },
    ),
    dispatcherRetryMaxMs: readNumberEnv(
      env,
      'NOTIFICATION_DISPATCHER_RETRY_MAX_MS',
      DEFAULT_NOTIFICATION_DISPATCHER_RETRY_MAX_MS,
      { min: 1_000 },
    ),
  });
}

export default registerAs('notificationDispatcher', () => createNotificationDispatcherSettings());
