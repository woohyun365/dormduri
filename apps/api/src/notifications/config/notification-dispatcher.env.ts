import { defineEnvKeys } from '#platform/config/environment/env-key.definition.js';
import {
  booleanEnv,
  numberEnv,
  type EnvSchemaDefinition,
} from '#platform/config/environment/joi-helpers.js';
import {
  DEFAULT_NOTIFICATION_DISPATCHER_BATCH_SIZE,
  DEFAULT_NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS,
  DEFAULT_NOTIFICATION_DISPATCHER_ENABLED,
  DEFAULT_NOTIFICATION_DISPATCHER_INTERVAL_MS,
  DEFAULT_NOTIFICATION_DISPATCHER_RETRY_BASE_MS,
  DEFAULT_NOTIFICATION_DISPATCHER_RETRY_MAX_MS,
} from './notification-dispatcher.config.js';

export const notificationDispatcherEnvSchema = {
  NOTIFICATION_DISPATCHER_ENABLED: booleanEnv(DEFAULT_NOTIFICATION_DISPATCHER_ENABLED),
  NOTIFICATION_DISPATCHER_INTERVAL_MS: numberEnv(DEFAULT_NOTIFICATION_DISPATCHER_INTERVAL_MS, {
    min: 100,
  }),
  NOTIFICATION_DISPATCHER_BATCH_SIZE: numberEnv(DEFAULT_NOTIFICATION_DISPATCHER_BATCH_SIZE, {
    min: 1,
  }),
  NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS: numberEnv(
    DEFAULT_NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS,
    { min: 1_000 },
  ),
  NOTIFICATION_DISPATCHER_RETRY_BASE_MS: numberEnv(DEFAULT_NOTIFICATION_DISPATCHER_RETRY_BASE_MS, {
    min: 100,
  }),
  NOTIFICATION_DISPATCHER_RETRY_MAX_MS: numberEnv(DEFAULT_NOTIFICATION_DISPATCHER_RETRY_MAX_MS, {
    min: 1_000,
  }),
} satisfies EnvSchemaDefinition;

export const notificationDispatcherEnvKeys = defineEnvKeys([
  ...[
    'NOTIFICATION_DISPATCHER_ENABLED',
    'NOTIFICATION_DISPATCHER_INTERVAL_MS',
    'NOTIFICATION_DISPATCHER_BATCH_SIZE',
    'NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS',
    'NOTIFICATION_DISPATCHER_RETRY_BASE_MS',
    'NOTIFICATION_DISPATCHER_RETRY_MAX_MS',
  ].map((key) => ({
    key,
    owner: 'notifications' as const,
    category: 'runtime' as const,
    source: 'process-env' as const,
    defaultPolicy: 'safe-local-default' as const,
    description: 'Notification outbox dispatcher runtime setting.',
  })),
] as const);
