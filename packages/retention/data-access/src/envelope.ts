import {
  createCipheriv,
  createDecipheriv,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import {
  rawX25519PublicKey,
  x25519PublicKeyFromRaw,
  type RetentionOpenKeyring,
  type RetentionSealKey,
} from './keys.js';

export const RETENTION_ENVELOPE_ALGORITHM = 'x25519-hkdf-sha256-aes-256-gcm';
/** The symmetric envelope of schema version 1. It is only opened; nothing seals it any more. */
export const LEGACY_RETENTION_ENVELOPE_ALGORITHM = 'aes-256-gcm';

const GCM = 'aes-256-gcm';
const IV_BYTES = 12;
const HKDF_INFO_PREFIX = 'dormduri:retention-envelope:v2:';

/**
 * Schema version 2: a fresh X25519 key per envelope, ECDH with the purpose's public key, HKDF-SHA256 (salt: the
 * ephemeral and recipient public keys, info: the key version) to an AES-256-GCM key; the caller's AAD (target and
 * source) authenticates the ciphertext.
 */
export interface RetentionEnvelope {
  schemaVersion: 2;
  algorithm: typeof RETENTION_ENVELOPE_ALGORITHM;
  keyVersion: string;
  ephemeralPublicKey: string;
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface LegacyRetentionEnvelope {
  schemaVersion: 1;
  algorithm: typeof LEGACY_RETENTION_ENVELOPE_ALGORITHM;
  keyVersion: string;
  iv: string;
  authTag: string;
  ciphertext: string;
}

/** No key of the envelope's version is in the keyring (lost, removed, or never installed). */
export class RetentionEnvelopeKeyUnavailableError extends Error {
  constructor(readonly keyVersion: string) {
    super('[retention-envelope] key unavailable for the envelope key version');
    this.name = 'RetentionEnvelopeKeyUnavailableError';
  }
}

export function sealRetentionEnvelope(input: {
  sealKey: RetentionSealKey;
  plaintext: unknown;
  aad: Buffer;
}): RetentionEnvelope {
  const ephemeral = generateKeyPairSync('x25519');
  const ephemeralPublicKey = rawX25519PublicKey(ephemeral.publicKey);
  const key = deriveEnvelopeKey(
    diffieHellman({ privateKey: ephemeral.privateKey, publicKey: input.sealKey.publicKey }),
    ephemeralPublicKey,
    input.sealKey.publicKeyRaw,
    input.sealKey.keyVersion,
  );
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(GCM, key, iv);
  cipher.setAAD(input.aad);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(input.plaintext), 'utf8'),
    cipher.final(),
  ]);
  return {
    schemaVersion: 2,
    algorithm: RETENTION_ENVELOPE_ALGORITHM,
    keyVersion: input.sealKey.keyVersion,
    ephemeralPublicKey: ephemeralPublicKey.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

/** Opens a schema version 2 envelope with its version's private key or a version 1 envelope with its old key. */
export function openRetentionEnvelope<T>(input: {
  keyring: RetentionOpenKeyring;
  envelope: unknown;
  aad: Buffer;
  parsePlaintext: (plaintext: unknown) => T;
}): T {
  const envelope = parseRetentionEnvelope(input.envelope);
  const plaintext =
    envelope.schemaVersion === 2
      ? openVersion2(input.keyring, envelope, input.aad)
      : openLegacy(input.keyring, envelope, input.aad);
  return input.parsePlaintext(JSON.parse(plaintext.toString('utf8')));
}

export function parseRetentionEnvelope(
  value: unknown,
): RetentionEnvelope | LegacyRetentionEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('[retention-envelope] envelope missing');
  }
  const candidate = value as Record<string, unknown>;
  const common =
    typeof candidate.keyVersion === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.authTag === 'string' &&
    typeof candidate.ciphertext === 'string';
  if (
    common &&
    candidate.schemaVersion === 2 &&
    candidate.algorithm === RETENTION_ENVELOPE_ALGORITHM &&
    typeof candidate.ephemeralPublicKey === 'string'
  ) {
    return candidate as unknown as RetentionEnvelope;
  }
  if (
    common &&
    candidate.schemaVersion === 1 &&
    candidate.algorithm === LEGACY_RETENTION_ENVELOPE_ALGORITHM
  ) {
    return candidate as unknown as LegacyRetentionEnvelope;
  }
  throw new Error('[retention-envelope] envelope invalid');
}

function openVersion2(keyring: RetentionOpenKeyring, envelope: RetentionEnvelope, aad: Buffer) {
  const openKey = keyring.x25519(envelope.keyVersion);
  if (!openKey) {
    throw new RetentionEnvelopeKeyUnavailableError(envelope.keyVersion);
  }
  const ephemeralPublicKey = Buffer.from(envelope.ephemeralPublicKey, 'base64');
  const key = deriveEnvelopeKey(
    diffieHellman({
      privateKey: openKey.privateKey,
      publicKey: x25519PublicKeyFromRaw(ephemeralPublicKey),
    }),
    ephemeralPublicKey,
    openKey.publicKeyRaw,
    envelope.keyVersion,
  );
  return decryptGcm(key, envelope, aad);
}

function openLegacy(keyring: RetentionOpenKeyring, envelope: LegacyRetentionEnvelope, aad: Buffer) {
  const key = keyring.legacy(envelope.keyVersion);
  if (!key) {
    throw new RetentionEnvelopeKeyUnavailableError(envelope.keyVersion);
  }
  return decryptGcm(key, envelope, aad);
}

function deriveEnvelopeKey(
  sharedSecret: Buffer,
  ephemeralPublicKey: Buffer,
  recipientPublicKey: Buffer,
  keyVersion: string,
): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      sharedSecret,
      Buffer.concat([ephemeralPublicKey, recipientPublicKey]),
      Buffer.from(`${HKDF_INFO_PREFIX}${keyVersion}`, 'utf8'),
      32,
    ),
  );
}

function decryptGcm(
  key: Buffer,
  envelope: { iv: string; authTag: string; ciphertext: string },
  aad: Buffer,
): Buffer {
  const decipher = createDecipheriv(GCM, key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAAD(aad);
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
}
