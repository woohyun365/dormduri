import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_ENV_KEYS } from '../../../src/app/config/environment/env-key.registry.js';
import { envValidationSchema } from '../../../src/app/config/environment/env.validation.js';

const apiRoot = process.cwd();
const sourceRoot = join(apiRoot, 'src');
const configRoots = [join(sourceRoot, 'app/config'), join(sourceRoot, 'platform/config')];

const envKeyInventory = [
  'NODE_ENV',
  'PORT',
  'TZ',
  'DATABASE_URL',
  'DIRECT_URL',
  'MIGRATION_DATABASE_URL',
  'RETENTION_WORKER_DATABASE_URL',
  'DATABASE_ADAPTER_CONNECT_TIMEOUT_MS',
  'DATABASE_ADAPTER_IDLE_TIMEOUT_MS',
  'DATABASE_POOL_MAX',
  'RETENTION_WORKER_DATABASE_POOL_MAX',
  'DATABASE_POOL_MIN',
  'DATABASE_QUERY_TIMEOUT_MS',
  'DATABASE_STATEMENT_TIMEOUT_MS',
  'DATABASE_APPLICATION_NAME',
  'RETENTION_WORKER_DATABASE_APPLICATION_NAME',
  'PRISMA_QUERY_LOG_EVENTS',
  'OBSERVABILITY_SERVICE_NAME',
  'LOG_LEVEL',
  'LOG_HASH_SECRET',
  'LOG_PRETTY',
  'METRICS_ENABLED',
  'METRICS_BEARER_TOKEN',
  'SENTRY_DSN',
  'SENTRY_RELEASE',
  'VERIFICATION_CODE_HMAC_SECRET',
  'AUTH_PERSISTENCE_HMAC_SECRET',
  'AUTH_PERSISTENCE_HMAC_KEY_VERSION',
  'AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64',
  'AUTH_MAIL_ENVELOPE_KEY_VERSION',
  'AUTH_MAIL_DISPATCHER_ENABLED',
  'AUTH_MAIL_DISPATCHER_INTERVAL_MS',
  'AUTH_MAIL_DISPATCHER_BATCH_SIZE',
  'AUTH_MAIL_DISPATCHER_CLAIM_LEASE_MS',
  'AUTH_MAIL_SEND_TIMEOUT_MS',
  'CODE_REQUEST_COOLDOWN_SECONDS',
  'CODE_REQUEST_BACKSTOP_WINDOW_SECONDS',
  'CODE_REQUEST_BACKSTOP_LIMIT',
  'AUTH_THROTTLE_LIMIT',
  'AUTH_LOGIN_BURST_LIMIT',
  'AUTH_LOGIN_BURST_WINDOW_SECONDS',
  'AUTH_LOGIN_SUSTAINED_LIMIT',
  'AUTH_LOGIN_SUSTAINED_WINDOW_SECONDS',
  'AUTH_CHANGE_PASSWORD_LIMIT',
  'AUTH_CHANGE_PASSWORD_WINDOW_SECONDS',
  'AUTH_RENEWAL_PREVIOUS_TOKEN_GRACE_ENABLED',
  'AUTH_PASSWORD_HASH_CONCURRENCY',
  'AUTH_PASSWORD_HASH_QUEUE_LIMIT',
  'AUTH_PASSWORD_HASH_WAIT_TIMEOUT_MS',
  'AUTH_SIGNUP_MODE',
  'AUTH_SIGNUP_ALLOWLIST',
  'AUTH_EXPIRED_SESSION_RETENTION_DAYS',
  'AUTH_VERIFICATION_CODE_RETENTION_DAYS',
  'AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS',
  'AUTH_LOGIN_ATTEMPT_RETENTION_DAYS',
  'AUTH_SECURITY_EVENT_RETENTION_DAYS',
  'EMAIL_PROVIDER',
  'SES_REGION',
  'SES_FROM_EMAIL',
  'SES_FROM_NAME',
  'SES_REPLY_TO_EMAIL',
  'SES_CONFIGURATION_SET',
  'SES_CREDENTIALS_FILE',
  'HTTP_TRUST_PROXY_HOPS',
  'HTTP_TRUST_PROXY_CIDRS',
  'HTTP_CORS_ALLOWED_ORIGINS',
  'REALTIME_ALLOWED_ORIGINS',
  'REALTIME_TRUST_PROXY',
  'REALTIME_ADAPTER_MESSAGE_KEY_BASE64',
  'CHAT_REALTIME_DISPATCHER_ENABLED',
  'CHAT_REALTIME_DISPATCHER_INTERVAL_MS',
  'CHAT_REALTIME_DISPATCHER_BATCH_SIZE',
  'CHAT_REALTIME_DISPATCHER_CLAIM_LEASE_MS',
  'CHAT_REALTIME_DISPATCHER_RETRY_BASE_MS',
  'CHAT_REALTIME_DISPATCHER_RETRY_MAX_MS',
  'CHAT_REALTIME_MESSAGE_USER_LIMIT',
  'CHAT_REALTIME_MESSAGE_USER_WINDOW_SECONDS',
  'CHAT_REALTIME_MESSAGE_PAIR_LIMIT',
  'CHAT_REALTIME_MESSAGE_PAIR_WINDOW_SECONDS',
  'CHAT_REALTIME_MESSAGE_BURST_LIMIT',
  'CHAT_REALTIME_MESSAGE_BURST_WINDOW_SECONDS',
  'REALTIME_TICKET_USER_LIMIT',
  'REALTIME_TICKET_USER_WINDOW_SECONDS',
  'REALTIME_TICKET_IP_LIMIT',
  'REALTIME_TICKET_IP_WINDOW_SECONDS',
  'REALTIME_WS_CONNECT_IP_LIMIT',
  'REALTIME_WS_CONNECT_IP_WINDOW_SECONDS',
  'REALTIME_WS_CONNECT_USER_LIMIT',
  'REALTIME_WS_CONNECT_USER_WINDOW_SECONDS',
  'REALTIME_WS_CONCURRENT_USER_LIMIT',
  'CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_LIMIT',
  'CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_WINDOW_SECONDS',
  'CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_LIMIT',
  'CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_WINDOW_SECONDS',
  'NOTIFICATION_DISPATCHER_ENABLED',
  'NOTIFICATION_DISPATCHER_INTERVAL_MS',
  'NOTIFICATION_DISPATCHER_BATCH_SIZE',
  'NOTIFICATION_DISPATCHER_CLAIM_LEASE_MS',
  'NOTIFICATION_DISPATCHER_RETRY_BASE_MS',
  'NOTIFICATION_DISPATCHER_RETRY_MAX_MS',
  'LEGAL_PUBLIC_READ_REUSE_WINDOW_MS',
  'LIFECYCLE_SWEEP_DISABLED_TASKS',
  'LIFECYCLE_SWEEP_ENABLED',
  'LIFECYCLE_SWEEP_INTERVAL_MS',
  'RETENTION_IDENTITY_PUBLIC_KEY_BASE64',
  'RETENTION_IDENTITY_KEY_VERSION',
  'RETENTION_IDENTITY_HMAC_KEY_BASE64',
  'RETENTION_IDENTITY_HMAC_KEY_VERSION',
  'RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64',
  'RETENTION_VAULT_CHAT_BODY_KEY_VERSION',
  'RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64',
  'RETENTION_VAULT_NICKNAME_AUDIT_KEY_VERSION',
  'RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_PUBLIC_KEY_BASE64',
  'RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_KEY_VERSION',
  'RETENTION_VAULT_SEASON_PROFILE_HISTORY_PUBLIC_KEY_BASE64',
  'RETENTION_VAULT_SEASON_PROFILE_HISTORY_KEY_VERSION',
  'RETENTION_VAULT_MATCH_HISTORY_PUBLIC_KEY_BASE64',
  'RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION',
  'RETENTION_VAULT_AUTH_SECURITY_RECORD_PUBLIC_KEY_BASE64',
  'RETENTION_VAULT_AUTH_SECURITY_RECORD_KEY_VERSION',
  'ROOMMATE_SEARCH_CURSOR_HMAC_SECRET',
  'PROFILE_DETAIL_ENTRY_TOKEN_HMAC_SECRET',
  'CHAT_THREAD_LIST_CURSOR_HMAC_SECRET',
  'SECRET_SOURCE',
  'SECRET_MOUNT_DIRECTORY',
  'SECRET_NAME_PREFIX',
] as const;

const configFactoryBaseline = {
  'app.config': {
    owner: 'platform/runtime',
    path: 'src/platform/runtime/app.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/platform/observability/observability.config.ts',
      'src/platform/runtime/app.env.ts',
      'src/app/bootstrap/prepare-runtime-environment.ts',
    ],
  },
  'auth-operations.config': {
    owner: 'user/auth/operations',
    path: 'src/user/auth/operations/config/auth-operations.config.ts',
    consumers: [
      'src/user/auth/operations/cleanup/auth-retention-disposal.tasks.ts',
      'src/user/auth/operations/config/auth-operations.env.ts',
      'src/app/config/composition/api-config.registry.ts',
    ],
  },
  'auth.config': {
    owner: 'user/auth',
    path: 'src/user/auth/config/auth.config.ts',
    consumers: [
      'src/user/auth/application/auth-address-record-eraser.service.ts',
      'src/user/auth/auth.module.ts',
      'src/user/auth/config/auth.env.ts',
      'src/user/auth/credentials/account-password-admission.service.ts',
      'src/user/auth/credentials/change-password-admission.service.ts',
      'src/user/auth/credentials/password-hashing/password-hash-admission.service.ts',
      'src/user/auth/login-attempts/network-throttle/auth-throttle.options.ts',
      'src/user/auth/mail/auth-mail-dispatcher.service.ts',
      'src/user/auth/mail/auth-mail-envelope-reader.service.ts',
      'src/user/auth/mail/auth-mail-envelope-writer.service.ts',
      'src/user/auth/security-events/auth-security-event.service.ts',
      'src/user/auth/sessions/renew-session.command.ts',
      'src/user/auth/verification/auth-verification.service.ts',
      'src/app/config/composition/api-config.registry.ts',
    ],
  },
  'chat-realtime.config': {
    owner: 'matching/chat/realtime',
    path: 'src/matching/chat/realtime/chat-realtime.config.ts',
    consumers: [
      'src/matching/chat/composition/chat.providers.ts',
      'src/matching/chat/realtime/chat-realtime-rate-limiter.service.ts',
      'src/matching/chat/realtime/chat-realtime.env.ts',
      'src/app/config/composition/api-config.registry.ts',
    ],
  },
  'database.config': {
    owner: 'platform/database',
    path: 'src/platform/database/database.config.ts',
    consumers: [
      'src/platform/background-jobs/background-job-lock.service.ts',
      'src/app/config/composition/api-config.registry.ts',
      'src/platform/database/database.env.ts',
      'src/platform/database/prisma.service.ts',
      'src/platform/realtime/listen/realtime-listen-channel-names.ts',
      'src/platform/realtime/listen/realtime-listen-connection.service.ts',
    ],
  },
  'email.config': {
    owner: 'platform/mail',
    path: 'src/platform/mail/email.config.ts',
    consumers: [
      'src/user/auth/adapters/email/email-sender.provider.ts',
      'src/user/auth/adapters/email/ses-email-sender.service.ts',
      'src/user/auth/composition/auth.providers.ts',
      'src/app/config/composition/api-config.registry.ts',
      'src/engagement/notifications/composition/notifications.providers.ts',
      'src/engagement/notifications/mail/notification-mail-sender.ts',
      'src/platform/mail/email.env.ts',
      'src/platform/mail/mail-provider.ts',
      'src/platform/mail/ses-mail-transport.ts',
      'src/platform/mail/ses-preflight.ts',
    ],
  },
  'http.config': {
    owner: 'platform/http',
    path: 'src/platform/http/http.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/platform/http/http-adapter.ts',
      'src/platform/http/http-runtime.ts',
      'src/platform/http/http.env.ts',
      'src/platform/realtime/realtime-platform.config.ts',
    ],
  },
  'legal.config': {
    owner: 'compliance/legal',
    path: 'src/compliance/legal/config/legal.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/compliance/legal/config/legal.env.ts',
      'src/compliance/legal/queries/legal-published-version.reader.ts',
    ],
  },
  'lifecycle.config': {
    owner: 'app/lifecycle',
    path: 'src/app/lifecycle/config/lifecycle.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/app/lifecycle/config/lifecycle.env.ts',
      'src/app/lifecycle/disabled-sweep-tasks.reporter.ts',
      'src/app/lifecycle/lifecycle-sweep.service.ts',
      'src/app/lifecycle/retention-sweep.scheduler.ts',
    ],
  },
  'notification-dispatcher.config': {
    owner: 'engagement/notifications',
    path: 'src/engagement/notifications/config/notification-dispatcher.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/engagement/notifications/config/notification-dispatcher.env.ts',
      'src/engagement/notifications/mail/notification-mail-dispatcher.service.ts',
      'src/engagement/notifications/outbox/notification-dispatcher.service.ts',
    ],
  },
  'observability.config': {
    owner: 'platform/observability',
    path: 'src/platform/observability/observability.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/platform/database/database-table-stats.service.ts',
      'src/platform/observability/logging/app-logger.service.ts',
      'src/platform/observability/logging/request-context.service.ts',
      'src/platform/observability/metrics/domain-prometheus-metrics.service.ts',
      'src/platform/observability/metrics/http-metrics.service.ts',
      'src/platform/observability/metrics/metrics-auth.guard.ts',
      'src/platform/observability/metrics/metrics.controller.ts',
      'src/platform/observability/metrics/prisma-pool-metrics.service.ts',
      'src/platform/observability/metrics/prometheus-registry.service.ts',
      'src/platform/observability/observability.env.ts',
    ],
  },
  'realtime-platform.config': {
    owner: 'platform/realtime',
    path: 'src/platform/realtime/realtime-platform.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/platform/realtime/connection/realtime-connection-limiter.service.ts',
      'src/platform/realtime/realtime-platform.env.ts',
      'src/platform/realtime/transport/realtime-allow-request-limiter.ts',
      'src/platform/realtime/transport/realtime-cluster-adapter.service.ts',
      'src/platform/realtime/transport/realtime-io.adapter.ts',
      'src/platform/realtime/transport/realtime-origin-policy.ts',
      'src/platform/realtime/transport/realtime-request-ip.ts',
    ],
  },
  'secret-source.config': {
    owner: 'platform/runtime',
    path: 'src/platform/runtime/secret-source.config.ts',
    consumers: [
      'src/app/config/composition/api-config.registry.ts',
      'src/app/config/secrets/secret-inventory.ts',
      'src/app/config/secrets/secret-materializer.ts',
      'src/app/bootstrap/prepare-runtime-environment.ts',
      'src/platform/health/checks/runtime-bootstrap-health.check.ts',
      'src/platform/runtime/bootstrap/runtime-bootstrap-receipt.ts',
      'src/platform/runtime/secret-source.env.ts',
    ],
  },
} as const;

describe('API configuration ownership boundary', () => {
  it('keeps validation schema and deployment metadata on the same key inventory', () => {
    const schemaDescription = envValidationSchema.describe() as {
      keys?: Record<string, unknown>;
    };
    const schemaKeys = Object.keys(schemaDescription.keys ?? {}).sort();
    const metadataKeys = ALL_ENV_KEYS.map(({ key }) => key).sort();

    expect(schemaKeys).toEqual([...envKeyInventory].sort());
    expect(metadataKeys).toEqual([...envKeyInventory].sort());
  });

  it('keeps config factories with their actual owners and records production consumers', () => {
    for (const [factoryName, baseline] of Object.entries(configFactoryBaseline)) {
      expect(baseline.owner.length).toBeGreaterThan(0);
      expect(existsSync(join(apiRoot, baseline.path))).toBe(true);
      expect(findFactoryConsumers(factoryName)).toEqual([...baseline.consumers].sort());
    }
  });

  it('keeps the config root free from product-domain config definitions', () => {
    for (const configRoot of configRoots) {
      const rootConfigFiles = readdirSync(configRoot)
        .filter((name) => name.endsWith('.config.ts') || name.endsWith('.env.ts'))
        .sort();

      expect(rootConfigFiles).toEqual([]);
      expect(existsSync(join(configRoot, 'schema'))).toBe(false);
      expect(existsSync(join(configRoot, 'env-keys'))).toBe(false);
    }
  });

  it('composes config factories, validation, and env metadata through one registry', () => {
    expect(existsSync(join(sourceRoot, 'app/config/composition/api-config.registry.ts'))).toBe(
      true,
    );
  });
});

function findFactoryConsumers(factoryName: string): string[] {
  const importPattern = new RegExp(
    `from\\s+['"][^'"]*${escapeRegExp(factoryName)}(?:\\.js)?['"]`,
    'u',
  );

  return walkTypeScriptFiles(sourceRoot)
    .filter((path) => !path.endsWith('.spec.ts'))
    .filter((path) => importPattern.test(readFileSync(path, 'utf8')))
    .map((path) => relative(apiRoot, path).replaceAll('\\', '/'))
    .sort();
}

function walkTypeScriptFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      return walkTypeScriptFiles(path);
    }
    return entry.isFile() && entry.name.endsWith('.ts') ? [path] : [];
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
