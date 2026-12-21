import { randomBytes } from 'node:crypto';
import {
  generateRetentionKeyPair,
  LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  RETENTION_KEY_PURPOSES,
} from '@repo/retention-data-access';
import { describe, expect, it } from 'vitest';
import { BackofficeSettingsError, loadBackofficeSettings } from './backoffice-settings.js';

const base = {
  BACKOFFICE_DATABASE_URL: 'postgresql://dormduri_backoffice:pw@db:5432/dormduri',
  BACKOFFICE_RETENTION_DATABASE_URL:
    'postgresql://dormduri_backoffice_retention:pw@db:5432/dormduri',
  BACKOFFICE_TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
};

const openKeys = (keyVersion = 'x25519-test') =>
  Object.fromEntries(
    RETENTION_KEY_PURPOSES.map((purpose) => [
      purpose,
      [
        {
          type: 'x25519',
          keyVersion,
          privateKeyBase64: generateRetentionKeyPair().privateKeyBase64,
        },
      ],
    ]),
  );

const disclosure = {
  BACKOFFICE_DISCLOSURE_DATABASE_URL:
    'postgresql://dormduri_backoffice_disclosure:pw@db:5432/dormduri',
  RETENTION_OPEN_KEYS_JSON: JSON.stringify(openKeys()),
  RETENTION_IDENTITY_HMAC_KEY_BASE64: randomBytes(32).toString('base64'),
  RETENTION_IDENTITY_HMAC_KEY_VERSION: 'hmac-test',
};

const rejected = (env: Record<string, string>) => {
  try {
    loadBackofficeSettings(env);
  } catch (error) {
    expect(error).toBeInstanceOf(BackofficeSettingsError);
    return (error as Error).message;
  }
  throw new Error('settings were accepted');
};

describe('backoffice settings', () => {
  it('reads the database URLs, pools and the 32-byte TOTP key', () => {
    const settings = loadBackofficeSettings({ ...base, NODE_ENV: 'test' });
    expect(settings.database.runtimePoolMax).toBe(5);
    expect(settings.database.retentionPoolMax).toBe(1);
    expect(settings.totpEncryptionKey).toHaveLength(32);
    expect(settings.retentionJob).toEqual({ enabled: false, intervalMs: 3_600_000 });
  });

  it('runs the cleanup job by default in production, which also needs the metrics token', () => {
    expect(() =>
      loadBackofficeSettings({ ...base, ...disclosure, NODE_ENV: 'production' }),
    ).toThrow(BackofficeSettingsError);
    const settings = loadBackofficeSettings({
      ...base,
      ...disclosure,
      NODE_ENV: 'production',
      BACKOFFICE_METRICS_BEARER_TOKEN: 'm'.repeat(32),
    });
    expect(settings.retentionJob.enabled).toBe(true);
  });

  it('runs the operations collector by default only in production, with an override', () => {
    expect(loadBackofficeSettings({ ...base, NODE_ENV: 'test' }).operationsCollector).toEqual({
      enabled: false,
    });
    const production = {
      ...base,
      ...disclosure,
      NODE_ENV: 'production',
      BACKOFFICE_METRICS_BEARER_TOKEN: 'm'.repeat(32),
    };
    expect(loadBackofficeSettings(production).operationsCollector.enabled).toBe(true);
    expect(
      loadBackofficeSettings({ ...production, BACKOFFICE_OPERATIONS_COLLECTOR_ENABLED: 'false' })
        .operationsCollector.enabled,
    ).toBe(false);
    expect(
      loadBackofficeSettings({
        ...base,
        NODE_ENV: 'development',
        BACKOFFICE_OPERATIONS_COLLECTOR_ENABLED: '1',
      }).operationsCollector.enabled,
    ).toBe(true);
  });

  it('refuses one URL for both LOGIN users and a key of another length, naming fields only', () => {
    const sameUrl = rejected({
      ...base,
      BACKOFFICE_RETENTION_DATABASE_URL: base.BACKOFFICE_DATABASE_URL,
    });
    expect(sameUrl).toContain('BACKOFFICE_RETENTION_DATABASE_URL');
    expect(sameUrl).not.toContain('pw@');
    expect(
      rejected({ ...base, BACKOFFICE_TOTP_ENCRYPTION_KEY: randomBytes(16).toString('base64') }),
    ).toContain('BACKOFFICE_TOTP_ENCRYPTION_KEY');
  });

  it('needs every retained data disclosure setting in production', () => {
    const production = {
      ...base,
      ...disclosure,
      NODE_ENV: 'production',
      BACKOFFICE_METRICS_BEARER_TOKEN: 'm'.repeat(32),
    };
    expect(loadBackofficeSettings(production).disclosure?.databaseUrl).toBe(
      disclosure.BACKOFFICE_DISCLOSURE_DATABASE_URL,
    );
    for (const field of Object.keys(disclosure)) {
      const without = Object.fromEntries(
        Object.entries(production).filter(([name]) => name !== field),
      );
      expect(rejected(without), field).toBe(
        `backoffice settings rejected: ${field} is required in production`,
      );
    }
  });

  it('refuses the local identity HMAC key and version of the repository in production only', () => {
    const local = {
      RETENTION_IDENTITY_HMAC_KEY_BASE64: LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64,
      RETENTION_IDENTITY_HMAC_KEY_VERSION: LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION,
    };
    const production = {
      ...base,
      ...disclosure,
      NODE_ENV: 'production',
      BACKOFFICE_METRICS_BEARER_TOKEN: 'm'.repeat(32),
    };
    const refusal = (field: string) =>
      `backoffice settings rejected: ${field} must not be the local default in production`;
    for (const [field, value] of Object.entries(local)) {
      expect(rejected({ ...production, [field]: value }), field).toBe(refusal(field));
    }
    const unpadded = LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64.replace(/=+$/u, '');
    expect(rejected({ ...production, RETENTION_IDENTITY_HMAC_KEY_BASE64: unpadded })).toBe(
      refusal('RETENTION_IDENTITY_HMAC_KEY_BASE64'),
    );
    expect(
      loadBackofficeSettings({ ...base, ...disclosure, ...local, NODE_ENV: 'test' }).disclosure
        ?.identityHmacKey.keyVersion,
    ).toBe(LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION);
  });

  it('has no disclosure settings outside production unless all four are set', () => {
    expect(loadBackofficeSettings({ ...base, NODE_ENV: 'test' }).disclosure).toBeNull();
    const settings = loadBackofficeSettings({ ...base, ...disclosure, NODE_ENV: 'test' });
    expect(settings.disclosure?.identityHmacKey.keyVersion).toBe('hmac-test');
    expect(settings.disclosure?.openKeyrings.IDENTITY.versions()).toEqual(['x25519-test']);
    expect(settings.disclosure?.openKeyrings.CHAT_BODY.x25519('x25519-test')).not.toBeNull();
    expect(
      rejected({
        ...base,
        NODE_ENV: 'test',
        BACKOFFICE_DISCLOSURE_DATABASE_URL: disclosure.BACKOFFICE_DISCLOSURE_DATABASE_URL,
      }),
    ).toContain('RETENTION_OPEN_KEYS_JSON is required with the other');
  });

  it('refuses a disclosure URL of another LOGIN user and broken keys without repeating a value', () => {
    const env = { ...base, ...disclosure, NODE_ENV: 'test' };
    for (const url of [base.BACKOFFICE_DATABASE_URL, base.BACKOFFICE_RETENTION_DATABASE_URL]) {
      const message = rejected({ ...env, BACKOFFICE_DISCLOSURE_DATABASE_URL: url });
      expect(message).toContain('BACKOFFICE_DISCLOSURE_DATABASE_URL must differ');
      expect(message).not.toContain('pw@');
    }
    const withoutChat = Object.fromEntries(
      Object.entries(openKeys()).filter(([purpose]) => purpose !== 'CHAT_BODY'),
    );
    for (const value of ['secret-not-json', JSON.stringify(withoutChat)]) {
      const message = rejected({ ...env, RETENTION_OPEN_KEYS_JSON: value });
      expect(message).toContain('RETENTION_OPEN_KEYS_JSON must be a JSON object');
      expect(message).not.toContain(value);
    }
    const shortKey = randomBytes(16).toString('base64');
    const message = rejected({ ...env, RETENTION_IDENTITY_HMAC_KEY_BASE64: shortKey });
    expect(message).toContain('RETENTION_IDENTITY_HMAC_KEY_BASE64 must be at least 32 bytes');
    expect(message).not.toContain(shortKey);
  });
});
