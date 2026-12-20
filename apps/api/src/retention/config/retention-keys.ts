import {
  createRetentionIdentityHmacKey,
  createRetentionSealKey,
  type RetentionIdentityHmacKey,
  type RetentionSealKey,
} from '@repo/retention-data-access';
import {
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  DEFAULT_RETENTION_KEY_VERSION,
  RETENTION_IDENTITY_HMAC_KEY_ENV,
  RETENTION_IDENTITY_HMAC_KEY_VERSION_ENV,
  RETENTION_IDENTITY_KEY_VERSION_ENV,
  RETENTION_IDENTITY_PUBLIC_KEY_ENV,
  RETENTION_VAULT_KEY_PURPOSES,
  retentionVaultKeyVersionEnv,
  retentionVaultPublicKeyEnv,
  type RetentionVaultKeyPurpose,
} from './retention-key-names.js';

export * from './retention-key-names.js';

// The user API holds public keys only: it seals envelopes and cannot open them (data-retention.md DR-R24). The private keys of every
// version live in the backoffice secret bundle.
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
