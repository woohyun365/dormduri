import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto';
import { z } from 'zod';

// Key version names become metric label values (api_retention_backlog_total state) and envelope fields, so they keep
// to a short, label-safe alphabet.
export const RETENTION_KEY_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,64}$/u;
// PKCS#8 DER prefix of an X25519 private key (RFC 8410): the raw 32 bytes follow it.
const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');
const X25519_KEY_BYTES = 32;
const LEGACY_KEY_BYTES = 32;

/** The public half of one purpose's key pair: the user API seals envelopes with it and cannot open them. */
export interface RetentionSealKey {
  readonly keyVersion: string;
  readonly publicKey: KeyObject;
  readonly publicKeyRaw: Buffer;
}

export interface RetentionOpenX25519Key {
  readonly keyVersion: string;
  readonly privateKey: KeyObject;
  readonly publicKeyRaw: Buffer;
}

/**
 * The keys that open envelopes: the private key of every X25519 version still in use and the old symmetric
 * (aes-256-gcm) keys that only open schema version 1 envelopes. Only the backoffice secret bundle holds them.
 */
export interface RetentionOpenKeyring {
  x25519(keyVersion: string): RetentionOpenX25519Key | null;
  legacy(keyVersion: string): Buffer | null;
  versions(): readonly string[];
}

/**
 * One key pair per purpose: the retained identity and the six vault purposes (data-retention.md DR-R24). One key version
 * name covers every purpose, so keys are always looked up by purpose first and by version second.
 */
export const RETENTION_KEY_PURPOSES = [
  'IDENTITY',
  'CHAT_BODY',
  'NICKNAME_AUDIT',
  'ACADEMIC_IDENTITY_AUDIT',
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY',
  'AUTH_SECURITY_RECORD',
] as const;

export type RetentionKeyPurpose = (typeof RETENTION_KEY_PURPOSES)[number];

export type RetentionOpenKeyrings = Readonly<Record<RetentionKeyPurpose, RetentionOpenKeyring>>;

const openKeyEntrySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('x25519'),
    keyVersion: z.string(),
    privateKeyBase64: z.string(),
  }),
  z.object({
    type: z.literal('legacy-aes-256-gcm'),
    keyVersion: z.string(),
    keyBase64: z.string(),
  }),
]);

export type RetentionOpenKeyEntry = z.infer<typeof openKeyEntrySchema>;

export function assertRetentionKeyVersion(keyVersion: string): string {
  const trimmed = keyVersion.trim();
  if (!RETENTION_KEY_VERSION_PATTERN.test(trimmed)) {
    throw new Error('[retention-keys] key version must be 1-64 characters of A-Z a-z 0-9 . _ -');
  }
  return trimmed;
}

export function createRetentionSealKey(input: {
  publicKey: string | Buffer;
  keyVersion: string;
}): RetentionSealKey {
  const publicKeyRaw = decodeKeyBytes(input.publicKey, X25519_KEY_BYTES, 'public key');
  return {
    keyVersion: assertRetentionKeyVersion(input.keyVersion),
    publicKey: x25519PublicKeyFromRaw(publicKeyRaw),
    publicKeyRaw,
  };
}

/** Parses the JSON list of open key entries; a version name may appear once across both kinds. */
export function parseRetentionOpenKeyEntries(value: unknown): RetentionOpenKeyEntry[] {
  const parsed = z.array(openKeyEntrySchema).safeParse(value);
  if (!parsed.success) {
    throw new Error('[retention-keys] open key entries invalid');
  }
  return parsed.data;
}

export function createRetentionOpenKeyring(
  entries: readonly RetentionOpenKeyEntry[],
): RetentionOpenKeyring {
  const x25519 = new Map<string, RetentionOpenX25519Key>();
  const legacy = new Map<string, Buffer>();
  for (const entry of entries) {
    const keyVersion = assertRetentionKeyVersion(entry.keyVersion);
    if (x25519.has(keyVersion) || legacy.has(keyVersion)) {
      throw new Error(`[retention-keys] key version ${keyVersion} appears more than once`);
    }
    if (entry.type === 'x25519') {
      const privateKey = x25519PrivateKeyFromRaw(
        decodeKeyBytes(entry.privateKeyBase64, X25519_KEY_BYTES, 'private key'),
      );
      x25519.set(keyVersion, {
        keyVersion,
        privateKey,
        publicKeyRaw: rawX25519PublicKey(createPublicKey(privateKey)),
      });
    } else {
      legacy.set(keyVersion, decodeKeyBytes(entry.keyBase64, LEGACY_KEY_BYTES, 'legacy key'));
    }
  }
  const versions = Object.freeze([...x25519.keys(), ...legacy.keys()].sort());
  return {
    x25519: (keyVersion) => x25519.get(keyVersion) ?? null,
    legacy: (keyVersion) => legacy.get(keyVersion) ?? null,
    versions: () => versions,
  };
}

/**
 * The open keyrings of every purpose from one JSON object, `{"<PURPOSE>": [open key entries]}` (the backoffice secret
 * bundle value). A missing, empty or unknown purpose is refused, so a bundle that cannot open one purpose never starts.
 */
export function parseRetentionOpenKeyrings(value: unknown): RetentionOpenKeyrings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('[retention-keys] open keys must be an object of purposes');
  }
  const unknown = Object.keys(value).filter(
    (name) => !(RETENTION_KEY_PURPOSES as readonly string[]).includes(name),
  );
  if (unknown.length > 0) {
    throw new Error('[retention-keys] open keys name an unknown purpose');
  }
  const byPurpose = value as Partial<Record<RetentionKeyPurpose, unknown>>;
  return Object.fromEntries(
    RETENTION_KEY_PURPOSES.map((purpose) => {
      const entries = parseRetentionOpenKeyEntries(byPurpose[purpose]);
      if (entries.length === 0) {
        throw new Error(`[retention-keys] ${purpose} has no open key`);
      }
      return [purpose, createRetentionOpenKeyring(entries)];
    }),
  ) as unknown as RetentionOpenKeyrings;
}

/** A new X25519 key pair as raw 32-byte base64 strings (the key generation tool and tests). */
export function generateRetentionKeyPair(): { publicKeyBase64: string; privateKeyBase64: string } {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const der = privateKey.export({ format: 'der', type: 'pkcs8' });
  return {
    publicKeyBase64: rawX25519PublicKey(publicKey).toString('base64'),
    privateKeyBase64: Buffer.from(der.subarray(X25519_PKCS8_PREFIX.length)).toString('base64'),
  };
}

export function x25519PublicKeyFromRaw(raw: Buffer): KeyObject {
  return createPublicKey({
    key: { kty: 'OKP', crv: 'X25519', x: raw.toString('base64url') },
    format: 'jwk',
  });
}

export function rawX25519PublicKey(publicKey: KeyObject): Buffer {
  const jwk = publicKey.export({ format: 'jwk' });
  if (typeof jwk.x !== 'string') {
    throw new Error('[retention-keys] public key invalid');
  }
  return Buffer.from(jwk.x, 'base64url');
}

function x25519PrivateKeyFromRaw(raw: Buffer): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, raw]),
    format: 'der',
    type: 'pkcs8',
  });
}

function decodeKeyBytes(value: string | Buffer, length: number, label: string): Buffer {
  const bytes =
    typeof value === 'string' ? Buffer.from(value.trim(), 'base64') : Buffer.from(value);
  if (bytes.length !== length) {
    throw new Error(`[retention-keys] ${label} must be ${length} bytes`);
  }
  return bytes;
}
