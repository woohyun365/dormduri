import { describe, expect, it } from 'vitest';
import { CHAT_THREAD_LIST_CURSOR_HMAC_SECRET_ENV } from '#matching/chat/queries/chat-thread-list-cursor.js';
import {
  PROFILE_DETAIL_ENTRY_TOKEN_HMAC_SECRET_ENV,
  ROOMMATE_SEARCH_CURSOR_HMAC_SECRET_ENV,
} from '#matching/roommate-search/pagination/roommate-search-token.codec.js';
import { DEFAULT_LOG_HASH_SECRET } from '#platform/observability/observability.config.js';
import { SECRET_NAME_PREFIX_ENV } from '#platform/config/secrets/secret-name-prefix.constants.js';
import { envValidationSchema } from './env.validation.js';

const validBase64Key = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

function productionEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://api:password@db.internal:5432/api',
    DIRECT_URL: 'postgresql://migration:password@db.internal:5432/api',
    RETENTION_WORKER_DATABASE_URL: 'postgresql://retention_worker:password@db.internal:5432/api',
    MIGRATION_DATABASE_URL: 'postgresql://migration:password@db.internal:5432/api',
    LOG_HASH_SECRET: 'production-log-hash-secret',
    METRICS_BEARER_TOKEN: 'production-metrics-token',
    VERIFICATION_CODE_HMAC_SECRET: 'production-verification-secret',
    AUTH_PERSISTENCE_HMAC_SECRET: 'production-auth-persistence-secret',
    AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64: validBase64Key,
    AUTH_MAIL_ENVELOPE_KEY_VERSION: 'production-v1',
    AUTH_SIGNUP_ALLOWLIST: '[]',
    RETENTION_IDENTITY_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_IDENTITY_KEY_VERSION: 'x25519-production-v1',
    RETENTION_IDENTITY_HMAC_KEY_BASE64: validBase64Key,
    RETENTION_IDENTITY_HMAC_KEY_VERSION: 'hmac-production-v1',
    RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_VAULT_CHAT_BODY_KEY_VERSION: 'x25519-production-v1',
    RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_VAULT_NICKNAME_AUDIT_KEY_VERSION: 'x25519-production-v1',
    RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_KEY_VERSION: 'x25519-production-v1',
    RETENTION_VAULT_SEASON_PROFILE_HISTORY_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_VAULT_SEASON_PROFILE_HISTORY_KEY_VERSION: 'x25519-production-v1',
    RETENTION_VAULT_MATCH_HISTORY_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION: 'x25519-production-v1',
    RETENTION_VAULT_AUTH_SECURITY_RECORD_PUBLIC_KEY_BASE64: validBase64Key,
    RETENTION_VAULT_AUTH_SECURITY_RECORD_KEY_VERSION: 'x25519-production-v1',
    [ROOMMATE_SEARCH_CURSOR_HMAC_SECRET_ENV]: 'production-roommate-search-secret',
    [PROFILE_DETAIL_ENTRY_TOKEN_HMAC_SECRET_ENV]: 'production-profile-detail-secret',
    [CHAT_THREAD_LIST_CURSOR_HMAC_SECRET_ENV]: 'production-chat-thread-list-secret',
    REALTIME_ADAPTER_MESSAGE_KEY_BASE64: validBase64Key,
    EMAIL_PROVIDER: 'ses',
    SES_REGION: 'ap-northeast-2',
    SES_FROM_EMAIL: 'no-reply@example.com',
    SES_REPLY_TO_EMAIL: 'support@example.com',
    SES_CREDENTIALS_FILE: '/run/aws/dormduri-api-ses/credentials.json',
    ...overrides,
  };
}

function errorPaths(env: Record<string, string | undefined>): string[] {
  const { error } = envValidationSchema.validate(env, { abortEarly: false });
  return error?.details.map((detail) => detail.path.join('.')) ?? [];
}

describe('envValidationSchema', () => {
  it('keeps local/test safe defaults available', () => {
    const result = envValidationSchema.validate({ NODE_ENV: 'test' }, { abortEarly: false });
    const value = result.value as unknown as Record<string, unknown>;

    expect(result.error).toBeUndefined();
    expect(value).toMatchObject({
      NODE_ENV: 'test',
      EMAIL_PROVIDER: 'stub',
      SECRET_SOURCE: 'env',
      HTTP_TRUST_PROXY_HOPS: 0,
      AUTH_LOGIN_BURST_LIMIT: 30,
      AUTH_LOGIN_BURST_WINDOW_SECONDS: 60,
      AUTH_LOGIN_SUSTAINED_LIMIT: 120,
      AUTH_LOGIN_SUSTAINED_WINDOW_SECONDS: 600,
      AUTH_CHANGE_PASSWORD_LIMIT: 10,
      AUTH_CHANGE_PASSWORD_WINDOW_SECONDS: 600,
      AUTH_RENEWAL_PREVIOUS_TOKEN_GRACE_ENABLED: true,
      AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS: 7,
    });
  });

  it('trusted proxy와 login throttle topology는 구조화된 값만 허용한다', () => {
    expect(
      envValidationSchema.validate({
        NODE_ENV: 'test',
        HTTP_TRUST_PROXY_HOPS: '2',
        HTTP_TRUST_PROXY_CIDRS: '',
        AUTH_LOGIN_BURST_LIMIT: '30',
        AUTH_LOGIN_SUSTAINED_LIMIT: '120',
      }).value,
    ).toMatchObject({
      HTTP_TRUST_PROXY_HOPS: 2,
      AUTH_LOGIN_BURST_LIMIT: 30,
      AUTH_LOGIN_SUSTAINED_LIMIT: 120,
    });
    expect(
      errorPaths(productionEnv({ HTTP_TRUST_PROXY_CIDRS: 'client-controlled-header' })),
    ).toContain('HTTP_TRUST_PROXY_CIDRS');
    expect(errorPaths(productionEnv({ AUTH_LOGIN_BURST_LIMIT: '0' }))).toContain(
      'AUTH_LOGIN_BURST_LIMIT',
    );
  });

  it('previous renewal grace rollback flag는 boolean 값만 허용한다', () => {
    expect(
      envValidationSchema.validate({
        NODE_ENV: 'test',
        AUTH_RENEWAL_PREVIOUS_TOKEN_GRACE_ENABLED: 'false',
      }).value,
    ).toMatchObject({
      AUTH_RENEWAL_PREVIOUS_TOKEN_GRACE_ENABLED: false,
    });
    expect(
      errorPaths(
        productionEnv({
          AUTH_RENEWAL_PREVIOUS_TOKEN_GRACE_ENABLED: 'sometimes',
        }),
      ),
    ).toContain('AUTH_RENEWAL_PREVIOUS_TOKEN_GRACE_ENABLED');
  });

  // 공개 법적 문서 읽기의 DB 읽기 창(D-LC17). 운영 compose는 값을 두지 않아 기본 5초이고, 0이면 창이 없다.
  it('legal public read reuse window defaults to 5 s, allows 0 and rejects values outside 0..60000 ms', () => {
    const windowOf = (env: Record<string, string>) =>
      (
        envValidationSchema.validate({ NODE_ENV: 'test', ...env }).value as unknown as Record<
          string,
          unknown
        >
      ).LEGAL_PUBLIC_READ_REUSE_WINDOW_MS;
    expect(windowOf({})).toBe(5_000);
    expect(windowOf({ LEGAL_PUBLIC_READ_REUSE_WINDOW_MS: '0' })).toBe(0);
    expect(windowOf({ LEGAL_PUBLIC_READ_REUSE_WINDOW_MS: '60000' })).toBe(60_000);
    for (const value of ['-1', '60001', '1.5', 'soon']) {
      expect(
        errorPaths(productionEnv({ LEGAL_PUBLIC_READ_REUSE_WINDOW_MS: value })),
        value,
      ).toContain('LEGAL_PUBLIC_READ_REUSE_WINDOW_MS');
    }
    expect(errorPaths(productionEnv())).not.toContain('LEGAL_PUBLIC_READ_REUSE_WINDOW_MS');
  });

  it('accepts a complete production baseline', () => {
    const { error } = envValidationSchema.validate(productionEnv(), { abortEarly: false });

    expect(error).toBeUndefined();
  });

  it('does not require deploy-time migration credentials in the API runtime', () => {
    const { error } = envValidationSchema.validate(
      productionEnv({ DIRECT_URL: undefined, MIGRATION_DATABASE_URL: undefined }),
      { abortEarly: false },
    );

    expect(error).toBeUndefined();
  });

  it('requires critical production secrets', () => {
    expect(errorPaths(productionEnv({ LOG_HASH_SECRET: undefined }))).toContain('LOG_HASH_SECRET');
    expect(errorPaths(productionEnv({ METRICS_BEARER_TOKEN: undefined }))).toContain(
      'METRICS_BEARER_TOKEN',
    );
    expect(errorPaths(productionEnv({ VERIFICATION_CODE_HMAC_SECRET: undefined }))).toContain(
      'VERIFICATION_CODE_HMAC_SECRET',
    );
    expect(errorPaths(productionEnv({ AUTH_PERSISTENCE_HMAC_SECRET: undefined }))).toContain(
      'AUTH_PERSISTENCE_HMAC_SECRET',
    );
    expect(
      errorPaths(productionEnv({ AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64: undefined })),
    ).toContain('AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64');
  });

  it('requires the realtime adapter message key in production as base64', () => {
    expect(errorPaths(productionEnv())).not.toContain('REALTIME_ADAPTER_MESSAGE_KEY_BASE64');
    expect(errorPaths(productionEnv({ REALTIME_ADAPTER_MESSAGE_KEY_BASE64: undefined }))).toContain(
      'REALTIME_ADAPTER_MESSAGE_KEY_BASE64',
    );
    expect(
      errorPaths(
        productionEnv({ REALTIME_ADAPTER_MESSAGE_KEY_BASE64: 'REPLACE_WITH_BASE64_32_BYTE_KEY' }),
      ),
    ).toContain('REALTIME_ADAPTER_MESSAGE_KEY_BASE64');
  });

  it('rejects production placeholders and local default secret values', () => {
    expect(
      errorPaths(productionEnv({ DATABASE_URL: 'postgresql://api:REPLACE_ME@db/api' })),
    ).toContain('DATABASE_URL');
    expect(
      errorPaths(productionEnv({ DATABASE_URL: 'postgresql://api:password@localhost/api' })),
    ).toContain('DATABASE_URL');
    expect(errorPaths(productionEnv({ LOG_HASH_SECRET: DEFAULT_LOG_HASH_SECRET }))).toContain(
      'LOG_HASH_SECRET',
    );
    expect(
      errorPaths(
        productionEnv({ [ROOMMATE_SEARCH_CURSOR_HMAC_SECRET_ENV]: 'local-cursor-secret' }),
      ),
    ).toContain(ROOMMATE_SEARCH_CURSOR_HMAC_SECRET_ENV);
  });

  it('requires explicit SES email provider selection in production', () => {
    expect(errorPaths(productionEnv({ EMAIL_PROVIDER: undefined }))).toContain('EMAIL_PROVIDER');
    expect(errorPaths(productionEnv({ EMAIL_PROVIDER: 'stub' }))).toContain('EMAIL_PROVIDER');
  });

  it('requires SES region and sender when SES is selected', () => {
    expect(errorPaths(productionEnv({ SES_REGION: undefined }))).toContain('SES_REGION');
    // Without the host credential file the SDK would fall back to the default AWS provider chain.
    expect(errorPaths(productionEnv({ SES_CREDENTIALS_FILE: undefined }))).toEqual([
      'SES_CREDENTIALS_FILE',
    ]);
    expect(errorPaths(productionEnv({ SES_CREDENTIALS_FILE: 'credentials.json' }))).toEqual([
      'SES_CREDENTIALS_FILE',
    ]);
    expect(errorPaths({ NODE_ENV: 'test' })).toEqual([]);
    expect(errorPaths({ NODE_ENV: 'development' })).not.toContain('SES_CREDENTIALS_FILE');
    expect(errorPaths(productionEnv({ SES_FROM_EMAIL: undefined }))).toContain('SES_FROM_EMAIL');
  });

  it('requires the SES Reply-To mailbox when SES is selected', () => {
    expect(errorPaths(productionEnv({ SES_REPLY_TO_EMAIL: undefined }))).toContain(
      'SES_REPLY_TO_EMAIL',
    );
    expect(
      errorPaths(productionEnv({ SES_REPLY_TO_EMAIL: 'REPLACE_WITH_PUBLIC_INQUIRY_MAILBOX' })),
    ).toContain('SES_REPLY_TO_EMAIL');
  });

  it('allows only supported secret sources', () => {
    expect(
      errorPaths(
        productionEnv({
          SECRET_SOURCE: 'aws-secrets-manager',
          [SECRET_NAME_PREFIX_ENV]: '/dormduri/production/api',
        }),
      ),
    ).toEqual([]);
    expect(errorPaths(productionEnv({ SECRET_SOURCE: 'local-file' }))).toContain('SECRET_SOURCE');
  });

  it('requires a Secrets Manager name prefix when production selects aws-secrets-manager', () => {
    expect(errorPaths(productionEnv({ SECRET_SOURCE: 'aws-secrets-manager' }))).toContain(
      SECRET_NAME_PREFIX_ENV,
    );
    expect(
      errorPaths(
        productionEnv({
          SECRET_SOURCE: 'aws-secrets-manager',
          [SECRET_NAME_PREFIX_ENV]: 'dormduri/production/api',
        }),
      ),
    ).toContain(SECRET_NAME_PREFIX_ENV);
    expect(
      errorPaths(
        productionEnv({
          SECRET_SOURCE: 'aws-secrets-manager',
          [SECRET_NAME_PREFIX_ENV]: '/dormduri/production/api',
        }),
      ),
    ).toEqual([]);
  });

  it('rejects wildcard and non-origin CORS values', () => {
    expect(errorPaths(productionEnv({ HTTP_CORS_ALLOWED_ORIGINS: '*' }))).toContain(
      'HTTP_CORS_ALLOWED_ORIGINS',
    );
    expect(
      errorPaths(productionEnv({ HTTP_CORS_ALLOWED_ORIGINS: 'https://app.example.com/path' })),
    ).toContain('HTTP_CORS_ALLOWED_ORIGINS');
    expect(
      errorPaths(
        productionEnv({
          HTTP_CORS_ALLOWED_ORIGINS: 'https://app.example.com, https://admin.example.com',
        }),
      ),
    ).toEqual([]);
  });
});
