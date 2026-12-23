import { createHmac } from 'node:crypto';

/** What both APIs use outside production, so a local backoffice finds what a local user API wrote. */
export const LOCAL_AUTH_PERSISTENCE_HMAC_SECRET = 'local-auth-persistence-hmac-secret';
export const LOCAL_AUTH_PERSISTENCE_HMAC_KEY_VERSION = 'v1';

export type AuthPersistenceDimension = 'subject' | 'request-ip' | 'user-agent';

/**
 * The keyed hash under which an address, a request IP or a browser is stored. The user API writes it and the backoffice
 * API computes the same one to find the records of an address; the app passes the secret.
 */
export function hashAuthPersistenceDimension(
  dimension: AuthPersistenceDimension,
  value: string,
  secret: string,
  keyVersion: string = LOCAL_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
): string {
  const normalized = value.trim().toLowerCase();
  const normalizedKeyVersion = normalizeKeyVersion(keyVersion);
  const digest = createHmac('sha256', secret)
    .update(`${normalizedKeyVersion}\0${dimension}\0${normalized}`)
    .digest('hex');

  return `${normalizedKeyVersion}:${digest}`;
}

function normalizeKeyVersion(keyVersion: string) {
  const normalized = keyVersion.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(normalized)) {
    throw new Error('[AuthPersistenceDimension] invalid HMAC key version');
  }
  return normalized;
}
