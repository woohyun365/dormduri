import {
  generateRetentionKeyPair,
  LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  RETENTION_KEY_PURPOSES,
  RETENTION_KEY_VERSION_PATTERN,
} from '@repo/retention-data-access';
import { describe, expect, it } from 'vitest';
import { envValidationSchema } from './environment/env.validation.js';
import {
  createEnvRetentionVaultSealKeyring,
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  DEFAULT_RETENTION_KEY_VERSION,
  readRetainedIdentitySealKey,
  readRetentionIdentityHmacKey,
} from '#compliance/retention/config/retention-keys.js';
import {
  RETENTION_ENV_KEY_VERSION_PATTERN,
  RETENTION_VAULT_KEY_PURPOSES,
} from '#compliance/retention/config/retention-key-names.js';
import { retentionEnvSchema } from '#compliance/retention/config/retention.env.js';

const publicKey = generateRetentionKeyPair().publicKeyBase64;

function validateRetention(env: Record<string, string>) {
  return envValidationSchema.validate(env, { allowUnknown: true, abortEarly: false });
}

function productionRetentionEnv(overrides: Record<string, string> = {}) {
  const env: Record<string, string> = { NODE_ENV: 'production' };
  for (const key of Object.keys(retentionEnvSchema)) {
    env[key] = key.endsWith('_KEY_VERSION')
      ? 'x25519-2026-12'
      : key === 'RETENTION_IDENTITY_HMAC_KEY_BASE64'
        ? Buffer.alloc(32, 9).toString('base64')
        : publicKey;
  }
  return { ...env, ...overrides };
}

function retentionErrorKeys(env: Record<string, string>) {
  const { error } = validateRetention(env);
  // A key can fail more than one rule; each key is listed once.
  return [
    ...new Set(
      (error?.details ?? [])
        .map((detail) => String(detail.path[0]))
        .filter((key) => Object.hasOwn(retentionEnvSchema, key)),
    ),
  ].sort();
}

describe('retention key env', () => {
  it('봉투를 만드는 key 용도와 백오피스가 여는 key 용도가 같다', () => {
    expect([...RETENTION_KEY_PURPOSES].sort()).toEqual(
      ['IDENTITY', ...RETENTION_VAULT_KEY_PURPOSES].sort(),
    );
  });

  it('production은 저장소에 있는 local 식별 HMAC key를 base64 표기와 무관하게 받지 않는다', () => {
    const unpadded = DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64.replace(/=+$/u, '');
    for (const key of [DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64, unpadded]) {
      expect(
        retentionErrorKeys(productionRetentionEnv({ RETENTION_IDENTITY_HMAC_KEY_BASE64: key })),
      ).toEqual(['RETENTION_IDENTITY_HMAC_KEY_BASE64']);
    }
    expect(
      retentionErrorKeys({
        RETENTION_IDENTITY_HMAC_KEY_BASE64: DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
      }),
    ).toEqual([]);
  });

  it('local 식별 HMAC key와 그 판 이름은 백오피스가 거부하는 보존 library 값과 같다', () => {
    expect(DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64).toBe(
      LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64,
    );
    expect(DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION).toBe(
      LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION,
    );
  });

  it('env schema의 key version 형식은 보존 library 형식과 같다', () => {
    expect(RETENTION_ENV_KEY_VERSION_PATTERN.source).toBe(RETENTION_KEY_VERSION_PATTERN.source);
    expect(RETENTION_ENV_KEY_VERSION_PATTERN.flags).toBe(RETENTION_KEY_VERSION_PATTERN.flags);
  });

  it('production은 공개키·key version·HMAC key와 그 판 이름을 모두 요구하고 local 기본값과 옛 대칭 version을 받지 않는다', () => {
    expect(retentionErrorKeys(productionRetentionEnv())).toEqual([]);
    expect(retentionErrorKeys({ NODE_ENV: 'production' })).toEqual(
      Object.keys(retentionEnvSchema).sort(),
    );
    expect(
      retentionErrorKeys(
        productionRetentionEnv({
          RETENTION_IDENTITY_KEY_VERSION: 'local-v1',
          RETENTION_VAULT_CHAT_BODY_KEY_VERSION: DEFAULT_RETENTION_KEY_VERSION,
          RETENTION_IDENTITY_HMAC_KEY_VERSION: DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
          RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION: 'version with space',
        }),
      ),
    ).toEqual([
      'RETENTION_IDENTITY_HMAC_KEY_VERSION',
      'RETENTION_IDENTITY_KEY_VERSION',
      'RETENTION_VAULT_CHAT_BODY_KEY_VERSION',
      'RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION',
    ]);
  });

  it('공개키는 32 byte, HMAC key는 32 byte 이상이어야 한다', () => {
    expect(
      retentionErrorKeys(
        productionRetentionEnv({
          RETENTION_IDENTITY_PUBLIC_KEY_BASE64: Buffer.alloc(16, 1).toString('base64'),
          RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64: Buffer.alloc(33, 1).toString('base64'),
          RETENTION_IDENTITY_HMAC_KEY_BASE64: Buffer.alloc(31, 1).toString('base64'),
        }),
      ),
    ).toEqual([
      'RETENTION_IDENTITY_HMAC_KEY_BASE64',
      'RETENTION_IDENTITY_PUBLIC_KEY_BASE64',
      'RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64',
    ]);
  });

  it('production 밖에서는 공개키가 없어도 되고 key version과 HMAC key는 local 기본값을 쓴다', () => {
    const { value } = validateRetention({ NODE_ENV: 'development' }) as {
      value: Record<string, unknown>;
    };
    expect(retentionErrorKeys({ NODE_ENV: 'development' })).toEqual([]);
    expect(value).toMatchObject({
      RETENTION_IDENTITY_KEY_VERSION: DEFAULT_RETENTION_KEY_VERSION,
      RETENTION_IDENTITY_HMAC_KEY_VERSION: DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
    });
    expect(
      retentionErrorKeys({ NODE_ENV: 'development', RETENTION_IDENTITY_KEY_VERSION: 'local-v1' }),
    ).toEqual(['RETENTION_IDENTITY_KEY_VERSION']);
  });

  it('key 읽기는 공개키가 없으면 null이고 있으면 그 version으로 봉인 key를 만든다', () => {
    expect(readRetainedIdentitySealKey({})).toBeNull();
    expect(createEnvRetentionVaultSealKeyring({}).getSealKey('CHAT_BODY')).toBeNull();
    expect(
      readRetainedIdentitySealKey({
        RETENTION_IDENTITY_PUBLIC_KEY_BASE64: publicKey,
        RETENTION_IDENTITY_KEY_VERSION: 'x25519-2026-12',
      }),
    ).toMatchObject({ keyVersion: 'x25519-2026-12' });
    expect(
      createEnvRetentionVaultSealKeyring({
        RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64: publicKey,
      }).getSealKey('CHAT_BODY'),
    ).toMatchObject({ keyVersion: DEFAULT_RETENTION_KEY_VERSION });
    expect(readRetentionIdentityHmacKey({})).toMatchObject({
      keyVersion: DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
    });
    expect(
      readRetentionIdentityHmacKey({
        RETENTION_IDENTITY_HMAC_KEY_BASE64: Buffer.alloc(32, 3).toString('base64'),
        RETENTION_IDENTITY_HMAC_KEY_VERSION: 'hmac-2026-12',
      }),
    ).toEqual({ keyVersion: 'hmac-2026-12', key: Buffer.alloc(32, 3) });
  });
});
