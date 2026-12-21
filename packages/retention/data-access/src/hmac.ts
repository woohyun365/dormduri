import { createHmac } from 'node:crypto';
import { normalizeEmail } from '@repo/account-contract';
import { assertRetentionKeyVersion } from './keys.js';
import { stableStringify } from './stable-json.js';

const MIN_HMAC_KEY_BYTES = 32;
// One key, three uses: the purpose prefix keeps a value of one use from matching another.
const EMAIL_PREFIX = 'dormduri:retention:email:v1\n';
const ACTOR_PREFIX = 'dormduri:retention:actor:v1\n';
const PAYLOAD_PREFIX = 'dormduri:retention:payload:v1\n';

/**
 * The identity HMAC key and version name of local environments. The repository holds them, so production refuses both
 * (production-runtime-safety.md PRS-R10). The user API env schema keeps its own copy; its retention-keys.spec.ts asserts
 * that the two are the same.
 */
export const LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64 =
  'bG9jYWwtcmV0ZW50aW9uLWlkZW50aXR5LWhtYWMtazE=';
export const LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION = 'local-hmac-v1';

/** The identity HMAC key; both API secret bundles hold it (the backoffice searches by email with it). */
export interface RetentionIdentityHmacKey {
  readonly keyVersion: string;
  readonly key: Buffer;
}

export function createRetentionIdentityHmacKey(input: {
  key: string | Buffer;
  keyVersion: string;
}): RetentionIdentityHmacKey {
  const key =
    typeof input.key === 'string'
      ? Buffer.from(input.key.trim(), 'base64')
      : Buffer.from(input.key);
  if (key.length < MIN_HMAC_KEY_BYTES) {
    throw new Error(`[retention-hmac] key must be at least ${MIN_HMAC_KEY_BYTES} bytes`);
  }
  return { keyVersion: assertRetentionKeyVersion(input.keyVersion), key };
}

/** RetainedIdentity.emailHash: 64 hex characters over the email normalized by the account contract. */
export function retainedEmailHash(hmacKey: RetentionIdentityHmacKey, email: string): string {
  return hmacHex(hmacKey, EMAIL_PREFIX + normalizeEmail(email));
}

/** RetainedIdentity.anonymizedActorKey: the first 24 hex characters over the user id and deletion time. */
export function retainedAnonymizedActorKey(
  hmacKey: RetentionIdentityHmacKey,
  userId: string,
  deletedAt: Date,
): string {
  return hmacHex(hmacKey, `${ACTOR_PREFIX}${userId}:${deletedAt.toISOString()}`).slice(0, 24);
}

/** RetainedVaultObject.payloadDigest: 64 hex characters over the payload with sorted keys. */
export function retainedPayloadDigest(hmacKey: RetentionIdentityHmacKey, payload: unknown): string {
  return hmacHex(hmacKey, PAYLOAD_PREFIX + stableStringify(payload));
}

function hmacHex(hmacKey: RetentionIdentityHmacKey, message: string): string {
  return createHmac('sha256', hmacKey.key).update(message, 'utf8').digest('hex');
}
