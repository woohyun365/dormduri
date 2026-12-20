import { defineEnvKeys } from '../config/environment/env-key.definition.js';
import {
  booleanEnv,
  numberEnv,
  optionalTrimmedString,
  type EnvSchemaDefinition,
} from '../config/environment/joi-helpers.js';
import {
  DEFAULT_REALTIME_TICKET_IP_LIMIT,
  DEFAULT_REALTIME_TICKET_IP_WINDOW_SECONDS,
  DEFAULT_REALTIME_TICKET_USER_LIMIT,
  DEFAULT_REALTIME_TICKET_USER_WINDOW_SECONDS,
  DEFAULT_REALTIME_WS_CONCURRENT_USER_LIMIT,
  DEFAULT_REALTIME_WS_CONNECT_IP_LIMIT,
  DEFAULT_REALTIME_WS_CONNECT_IP_WINDOW_SECONDS,
  DEFAULT_REALTIME_WS_CONNECT_USER_LIMIT,
  DEFAULT_REALTIME_WS_CONNECT_USER_WINDOW_SECONDS,
  REALTIME_ALLOWED_ORIGINS_ENV,
  REALTIME_TRUST_PROXY_ENV,
} from './realtime-platform.config.js';

export const realtimePlatformEnvSchema = {
  [REALTIME_ALLOWED_ORIGINS_ENV]: optionalTrimmedString(),
  [REALTIME_TRUST_PROXY_ENV]: booleanEnv(false),
  REALTIME_TICKET_USER_LIMIT: numberEnv(DEFAULT_REALTIME_TICKET_USER_LIMIT, { min: 1 }),
  REALTIME_TICKET_USER_WINDOW_SECONDS: numberEnv(DEFAULT_REALTIME_TICKET_USER_WINDOW_SECONDS, {
    min: 1,
  }),
  REALTIME_TICKET_IP_LIMIT: numberEnv(DEFAULT_REALTIME_TICKET_IP_LIMIT, { min: 1 }),
  REALTIME_TICKET_IP_WINDOW_SECONDS: numberEnv(DEFAULT_REALTIME_TICKET_IP_WINDOW_SECONDS, {
    min: 1,
  }),
  REALTIME_WS_CONNECT_IP_LIMIT: numberEnv(DEFAULT_REALTIME_WS_CONNECT_IP_LIMIT, { min: 1 }),
  REALTIME_WS_CONNECT_IP_WINDOW_SECONDS: numberEnv(DEFAULT_REALTIME_WS_CONNECT_IP_WINDOW_SECONDS, {
    min: 1,
  }),
  REALTIME_WS_CONNECT_USER_LIMIT: numberEnv(DEFAULT_REALTIME_WS_CONNECT_USER_LIMIT, { min: 1 }),
  REALTIME_WS_CONNECT_USER_WINDOW_SECONDS: numberEnv(
    DEFAULT_REALTIME_WS_CONNECT_USER_WINDOW_SECONDS,
    { min: 1 },
  ),
  REALTIME_WS_CONCURRENT_USER_LIMIT: numberEnv(DEFAULT_REALTIME_WS_CONCURRENT_USER_LIMIT, {
    min: 1,
  }),
} satisfies EnvSchemaDefinition;

export const realtimePlatformEnvKeys = defineEnvKeys([
  {
    key: REALTIME_ALLOWED_ORIGINS_ENV,
    owner: 'realtime',
    category: 'ingress',
    source: 'process-env',
    defaultPolicy: 'optional',
    targetRequired: true,
    description: 'Socket.IO origin allowlist.',
  },
  {
    key: REALTIME_TRUST_PROXY_ENV,
    owner: 'realtime',
    category: 'ingress',
    source: 'process-env',
    defaultPolicy: 'safe-local-default',
    targetRequired: true,
    description:
      'Opt-in realtime forwarding; requires explicit HTTP proxy peer IP/CIDRs and zero hops.',
  },
  ...[
    'REALTIME_TICKET_USER_LIMIT',
    'REALTIME_TICKET_USER_WINDOW_SECONDS',
    'REALTIME_TICKET_IP_LIMIT',
    'REALTIME_TICKET_IP_WINDOW_SECONDS',
    'REALTIME_WS_CONNECT_IP_LIMIT',
    'REALTIME_WS_CONNECT_IP_WINDOW_SECONDS',
    'REALTIME_WS_CONNECT_USER_LIMIT',
    'REALTIME_WS_CONNECT_USER_WINDOW_SECONDS',
    'REALTIME_WS_CONCURRENT_USER_LIMIT',
  ].map((key) => ({
    key,
    owner: 'realtime' as const,
    category: 'runtime' as const,
    source: 'process-env' as const,
    defaultPolicy: 'safe-local-default' as const,
    description: 'Realtime platform ticket and connection rate-limit setting.',
  })),
] as const);
