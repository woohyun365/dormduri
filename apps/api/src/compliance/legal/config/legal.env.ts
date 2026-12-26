import Joi from 'joi';
import { defineEnvKeys } from '#platform/config/environment/env-key.definition.js';
import type { EnvSchemaDefinition } from '#platform/config/environment/joi-helpers.js';
import {
  DEFAULT_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS,
  MAX_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS,
} from './legal.config.js';

export const legalEnvSchema = {
  LEGAL_PUBLIC_READ_REUSE_WINDOW_MS: Joi.number()
    .integer()
    .min(0)
    .max(MAX_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS)
    .default(DEFAULT_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS),
} satisfies EnvSchemaDefinition;

export const legalEnvKeys = defineEnvKeys([
  {
    key: 'LEGAL_PUBLIC_READ_REUSE_WINDOW_MS',
    owner: 'legal',
    category: 'runtime',
    source: 'process-env',
    defaultPolicy: 'safe-local-default',
    description:
      'Milliseconds public legal readings reuse one published version read (0 reads the database every request).',
  },
] as const);
