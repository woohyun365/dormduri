import type { ConfigModuleOptions } from '@nestjs/config';
import Joi from 'joi';
import emailConfig from '#platform/mail/email.config.js';
import { emailEnvKeys, emailEnvSchema } from '#platform/mail/email.env.js';
import authConfig from '#user/auth/config/auth.config.js';
import { authEnvKeys, authEnvSchema } from '#user/auth/config/auth.env.js';
import authOperationsConfig from '#user/auth/operations/config/auth-operations.config.js';
import {
  authOperationsEnvKeys,
  authOperationsEnvSchema,
} from '#user/auth/operations/config/auth-operations.env.js';
import { chatEnvKeys, chatEnvSchema } from '#matching/chat/config/chat.env.js';
import chatRealtimeConfig from '#matching/chat/realtime/chat-realtime.config.js';
import { realtimeEnvKeys, realtimeEnvSchema } from '#matching/chat/realtime/chat-realtime.env.js';
import realtimePlatformConfig, {
  readRealtimeProxyProfile,
} from '#platform/realtime/realtime-platform.config.js';
import {
  realtimePlatformEnvKeys,
  realtimePlatformEnvSchema,
} from '#platform/realtime/realtime-platform.env.js';
import legalConfig from '#compliance/legal/config/legal.config.js';
import { legalEnvKeys, legalEnvSchema } from '#compliance/legal/config/legal.env.js';
import lifecycleConfig from '../../lifecycle/config/lifecycle.config.js';
import { lifecycleEnvKeys, lifecycleEnvSchema } from '../../lifecycle/config/lifecycle.env.js';
import notificationDispatcherConfig from '#engagement/notifications/config/notification-dispatcher.config.js';
import {
  notificationDispatcherEnvKeys,
  notificationDispatcherEnvSchema,
} from '#engagement/notifications/config/notification-dispatcher.env.js';
import { databaseEnvKeys, databaseEnvSchema } from '#platform/database/database.env.js';
import databaseConfig from '#platform/database/database.config.js';
import { httpEnvKeys, httpEnvSchema } from '#platform/http/http.env.js';
import httpConfig from '#platform/http/http.config.js';
import observabilityConfig from '#platform/observability/observability.config.js';
import {
  observabilityEnvKeys,
  observabilityEnvSchema,
} from '#platform/observability/observability.env.js';
import appConfig from '#platform/runtime/app.config.js';
import { appEnvKeys, appEnvSchema } from '#platform/runtime/app.env.js';
import secretSourceConfig from '#platform/runtime/secret-source.config.js';
import { secretSourceEnvKeys, secretSourceEnvSchema } from '#platform/runtime/secret-source.env.js';
import { profileEnvKeys, profileEnvSchema } from '#matching/public-profiles/config/profile.env.js';
import {
  retentionEnvKeys,
  retentionEnvSchema,
} from '#compliance/retention/config/retention.env.js';
import {
  roommateSearchEnvKeys,
  roommateSearchEnvSchema,
} from '#matching/roommate-search/config/roommate-search.env.js';
import {
  defineApiConfigSlice,
  type ApiConfigSlice,
} from '#platform/config/environment/config-slice.js';
import type { EnvKeyDefinition } from '#platform/config/environment/env-key.definition.js';

export const API_CONFIG_SLICES = [
  defineApiConfigSlice({
    owner: 'platform/runtime',
    factory: appConfig,
    schema: appEnvSchema,
    envKeys: appEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'platform/database',
    factory: databaseConfig,
    schema: databaseEnvSchema,
    envKeys: databaseEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'platform/observability',
    factory: observabilityConfig,
    schema: observabilityEnvSchema,
    envKeys: observabilityEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'auth',
    factory: authConfig,
    schema: authEnvSchema,
    envKeys: authEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'auth/operations',
    factory: authOperationsConfig,
    schema: authOperationsEnvSchema,
    envKeys: authOperationsEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'platform/mail',
    factory: emailConfig,
    schema: emailEnvSchema,
    envKeys: emailEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'platform/http',
    factory: httpConfig,
    schema: httpEnvSchema,
    envKeys: httpEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'realtime',
    factory: realtimePlatformConfig,
    schema: realtimePlatformEnvSchema,
    envKeys: realtimePlatformEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'chat/realtime',
    factory: chatRealtimeConfig,
    schema: realtimeEnvSchema,
    envKeys: realtimeEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'notifications',
    factory: notificationDispatcherConfig,
    schema: notificationDispatcherEnvSchema,
    envKeys: notificationDispatcherEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'legal',
    factory: legalConfig,
    schema: legalEnvSchema,
    envKeys: legalEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'lifecycle',
    factory: lifecycleConfig,
    schema: lifecycleEnvSchema,
    envKeys: lifecycleEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'retention',
    schema: retentionEnvSchema,
    envKeys: retentionEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'roommate-search',
    schema: roommateSearchEnvSchema,
    envKeys: roommateSearchEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'profiles',
    schema: profileEnvSchema,
    envKeys: profileEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'chat',
    schema: chatEnvSchema,
    envKeys: chatEnvKeys,
  }),
  defineApiConfigSlice({
    owner: 'platform/runtime/secrets',
    factory: secretSourceConfig,
    schema: secretSourceEnvSchema,
    envKeys: secretSourceEnvKeys,
  }),
] as const satisfies readonly ApiConfigSlice[];

export function composeApiConfigRegistry(slices: readonly ApiConfigSlice[]) {
  const factories = slices.flatMap((slice) => (slice.factory ? [slice.factory] : []));
  const schemaEntries = slices.flatMap((slice) => Object.entries(slice.schema));
  const envKeys = slices.flatMap((slice) => slice.envKeys);

  assertUnique(
    'config factory',
    factories.map((factory) => String(factory.KEY)),
  );
  assertUnique(
    'env metadata key',
    envKeys.map(({ key }) => key),
  );
  assertUnique(
    'validation schema key',
    schemaEntries.map(([key]) => key),
  );

  const schemaKeys = schemaEntries.map(([key]) => key).sort();
  const metadataKeys = envKeys.map(({ key }) => key).sort();
  if (!sameValues(schemaKeys, metadataKeys)) {
    const schemaOnly = schemaKeys.filter((key) => !metadataKeys.includes(key));
    const metadataOnly = metadataKeys.filter((key) => !schemaKeys.includes(key));
    throw new Error(
      `[config] validation schema and env metadata keys differ; schema-only=${schemaOnly.join(',') || 'none'}; metadata-only=${metadataOnly.join(',') || 'none'}`,
    );
  }

  return {
    factories,
    validationSchema: Joi.object(Object.fromEntries(schemaEntries)).unknown(true),
    envKeys,
  } as const;
}

const apiConfigRegistry = composeApiConfigRegistry(API_CONFIG_SLICES);

export const API_CONFIG_FACTORIES = apiConfigRegistry.factories;
export const API_ENV_VALIDATION_SCHEMA = apiConfigRegistry.validationSchema.custom(
  (
    value: {
      REALTIME_TRUST_PROXY?: boolean;
      HTTP_TRUST_PROXY_HOPS?: number;
      HTTP_TRUST_PROXY_CIDRS?: string;
    },
    helpers,
  ) => {
    try {
      readRealtimeProxyProfile({
        REALTIME_TRUST_PROXY: String(value.REALTIME_TRUST_PROXY ?? false),
        HTTP_TRUST_PROXY_HOPS: String(value.HTTP_TRUST_PROXY_HOPS ?? 0),
        HTTP_TRUST_PROXY_CIDRS: String(value.HTTP_TRUST_PROXY_CIDRS ?? ''),
      });
      return value;
    } catch {
      return helpers.message({
        'any.custom':
          'Realtime forwarding requires explicit valid proxy peers and zero HTTP proxy hops.',
      });
    }
  },
  'realtime proxy activation profile',
);
export const API_ENV_KEYS: readonly EnvKeyDefinition[] = apiConfigRegistry.envKeys;
// The root ConfigModule options. Validation reports every invalid key and leaves process keys the API
// schema does not own alone; api-config.registry.spec.ts checks both through ConfigModule itself.
export const API_CONFIG_MODULE_OPTIONS = {
  isGlobal: true,
  cache: true,
  load: API_CONFIG_FACTORIES,
  validationSchema: API_ENV_VALIDATION_SCHEMA,
  validationOptions: {
    libraryOptions: {
      abortEarly: false,
      allowUnknown: true,
    },
  },
} satisfies ConfigModuleOptions;

function assertUnique(kind: string, values: readonly string[]): void {
  const duplicates = [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
  if (duplicates.length > 0) {
    throw new Error(`[config] duplicate ${kind}: ${duplicates.join(', ')}`);
  }
}

function sameValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
