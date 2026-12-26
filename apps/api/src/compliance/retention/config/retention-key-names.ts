// Key names, local defaults and the key version format of the retention keys. This module imports no package: the env
// schema (./retention.env.ts) reads it, and the env manifest check loads that schema where the retention library is not built.

/**
 * The key version format of the retention library (`RETENTION_KEY_VERSION_PATTERN`), kept here for the env schema;
 * retention-keys.spec.ts asserts that the two are the same.
 */
export const RETENTION_ENV_KEY_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,64}$/u;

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
