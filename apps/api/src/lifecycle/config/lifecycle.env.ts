import { defineEnvKeys } from '#platform/config/environment/env-key.definition.js';
import {
  DEFAULT_LIFECYCLE_SWEEP_ENABLED,
  DEFAULT_LIFECYCLE_SWEEP_INTERVAL_MS,
} from './lifecycle.config.js';
import {
  booleanEnv,
  numberEnv,
  optionalTrimmedString,
  type EnvSchemaDefinition,
} from '#platform/config/environment/joi-helpers.js';

export const lifecycleEnvSchema = {
  LIFECYCLE_SWEEP_ENABLED: booleanEnv(DEFAULT_LIFECYCLE_SWEEP_ENABLED),
  LIFECYCLE_SWEEP_INTERVAL_MS: numberEnv(DEFAULT_LIFECYCLE_SWEEP_INTERVAL_MS, { min: 1_000 }),
  LIFECYCLE_SWEEP_DISABLED_TASKS: optionalTrimmedString().allow(''),
} satisfies EnvSchemaDefinition;

export const lifecycleEnvKeys = defineEnvKeys([
  {
    key: 'LIFECYCLE_SWEEP_ENABLED',
    owner: 'lifecycle',
    category: 'runtime',
    source: 'process-env',
    defaultPolicy: 'safe-local-default',
    description: 'Lifecycle and retention sweep scheduler toggle.',
  },
  {
    key: 'LIFECYCLE_SWEEP_INTERVAL_MS',
    owner: 'lifecycle',
    category: 'runtime',
    source: 'process-env',
    defaultPolicy: 'safe-local-default',
    description: 'Lifecycle sweep scheduler interval.',
  },
  {
    key: 'LIFECYCLE_SWEEP_DISABLED_TASKS',
    owner: 'lifecycle',
    category: 'runtime',
    source: 'process-env',
    defaultPolicy: 'optional',
    description: 'Comma-separated sweep task names to skip; empty runs every task.',
  },
] as const);
