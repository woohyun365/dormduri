import {
  createRetentionIdentityHmacKey,
  createRetentionSealKey,
  type RetentionIdentityHmacKey,
  type RetentionSealKey,
} from '@repo/retention-data-access';

// The user API holds public keys only: it seals envelopes and cannot open them (data-retention.md DR-R24). The private keys of every
// version live in the backoffice secret bundle.

/** The key version outside production. Production names every version (retention.env.ts). */
export const DEFAULT_RETENTION_KEY_VERSION = 'local-v2';
/** The symmetric key version of schema version 1 envelopes; no public key takes this name. */
export const LEGACY_RETENTION_KEY_VERSION = 'local-v1';
export const DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64 =
  'bG9jYWwtcmV0ZW50aW9uLWlkZW50aXR5LWhtYWMtazE=';
export const DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION = 'local-hmac-v1';

export const RETENTION_IDENTITY_PUBLIC_KEY_ENV = 'RETENTION_IDENTITY_PUBLIC_KEY_BASE64';
export const RETENTION_IDENTITY_KEY_VERSION_ENV = 'RETENTION_IDENTITY_KEY_VERSION';
export const RETENTION_IDENTITY_HMAC_KEY_ENV = 'RETENTION_IDENTITY_HMAC_KEY_BASE64';
export const RETENTION_IDENTITY_HMAC_KEY_VERSION_ENV = 'RETENTION_IDENTITY_HMAC_KEY_VERSION';

// Vault key 용도 목록의 원본이다. 용도마다 `RETENTION_VAULT_<용도>_PUBLIC_KEY_BASE64`·`_KEY_VERSION`을 env
// schema(`./retention.env.ts`)와 배포 계약이 함께 선언한다(`test/operations/platform/retention-vault-key-contract.spec.ts`).
// Retained identity 식별 anchor는 vault 용도가 아니라 `RETENTION_IDENTITY_*` key를 쓴다.
export const RETENTION_VAULT_KEY_PURPOSES = [
  'CHAT_BODY',
  'NICKNAME_AUDIT',
  'ACADEMIC_IDENTITY_AUDIT',
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY',
  'AUTH_SECURITY_RECORD',
] as const;

export type RetentionVaultKeyPurpose = (typeof RETENTION_VAULT_KEY_PURPOSES)[number];

export function retentionVaultPublicKeyEnv(purpose: RetentionVaultKeyPurpose) {
  return `RETENTION_VAULT_${purpose}_PUBLIC_KEY_BASE64`;
}

export function retentionVaultKeyVersionEnv(purpose: RetentionVaultKeyPurpose) {
  return `RETENTION_VAULT_${purpose}_KEY_VERSION`;
}

/** The public key each vault purpose seals with; null when the purpose has no key (outside production). */
export interface RetentionVaultSealKeyring {
  getSealKey(purpose: RetentionVaultKeyPurpose): RetentionSealKey | null;
}

export function createStaticRetentionVaultSealKeyring(
  sealKeys: Partial<Record<RetentionVaultKeyPurpose, RetentionSealKey | null>>,
): RetentionVaultSealKeyring {
  return {
    getSealKey(purpose) {
      return sealKeys[purpose] ?? null;
    },
  };
}

export function createEnvRetentionVaultSealKeyring(
  env: NodeJS.ProcessEnv = process.env,
): RetentionVaultSealKeyring {
  return {
    getSealKey(purpose) {
      return readSealKey(
        env,
        retentionVaultPublicKeyEnv(purpose),
        retentionVaultKeyVersionEnv(purpose),
      );
    },
  };
}

export function resolveRetentionVaultSealKey(
  keyring: RetentionVaultSealKeyring | undefined,
  purpose: RetentionVaultKeyPurpose,
) {
  return (keyring ?? createEnvRetentionVaultSealKeyring()).getSealKey(purpose);
}

export function readRetainedIdentitySealKey(
  env: NodeJS.ProcessEnv = process.env,
): RetentionSealKey | null {
  return readSealKey(env, RETENTION_IDENTITY_PUBLIC_KEY_ENV, RETENTION_IDENTITY_KEY_VERSION_ENV);
}

/** The identity HMAC key: production sets it, other environments fall back to a fixed local key. */
export function readRetentionIdentityHmacKey(
  env: NodeJS.ProcessEnv = process.env,
): RetentionIdentityHmacKey {
  return createRetentionIdentityHmacKey({
    key: env[RETENTION_IDENTITY_HMAC_KEY_ENV]?.trim() || DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
    keyVersion:
      env[RETENTION_IDENTITY_HMAC_KEY_VERSION_ENV]?.trim() ||
      DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  });
}

function isRetentionVaultKeyPurpose(value: string): value is RetentionVaultKeyPurpose {
  return (RETENTION_VAULT_KEY_PURPOSES as readonly string[]).includes(value);
}

export function parseRetentionVaultKeyPurpose(value: string): RetentionVaultKeyPurpose {
  if (isRetentionVaultKeyPurpose(value)) {
    return value;
  }
  throw new Error('[retained-vault-owner] unsupported key purpose');
}

function readSealKey(
  env: NodeJS.ProcessEnv,
  publicKeyEnv: string,
  keyVersionEnv: string,
): RetentionSealKey | null {
  const publicKey = env[publicKeyEnv]?.trim();
  if (!publicKey) {
    return null;
  }
  return createRetentionSealKey({
    publicKey,
    keyVersion: env[keyVersionEnv]?.trim() || DEFAULT_RETENTION_KEY_VERSION,
  });
}
