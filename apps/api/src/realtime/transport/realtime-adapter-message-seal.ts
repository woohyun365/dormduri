import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** A sealed NOTIFY payload: this prefix, then base64url of iv, tag and ciphertext. */
const TEXT_PREFIX = 'v1.';
/** A sealed attachment row: this version byte, then iv, tag and ciphertext. */
const BYTES_VERSION = 0x01;

export class RealtimeAdapterMessageKeyError extends Error {
  constructor() {
    super('[RealtimeAdapterMessageSeal] the adapter message key must be 32 bytes of base64');
    this.name = 'RealtimeAdapterMessageKeyError';
  }
}

function decodeKey(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64.trim(), 'base64');
  if (key.length !== KEY_BYTES || key.toString('base64') !== keyBase64.trim()) {
    throw new RealtimeAdapterMessageKeyError();
  }
  return key;
}

/**
 * AES-256-GCM sealing of the messages the Socket.IO Postgres adapter puts in the database. A NOTIFY reaches every
 * role that can LISTEN in the database and any role can NOTIFY, so an instance seals what it sends and drops what does
 * not open with the key. The additional data binds each sealed value to where it travels: the channel for a NOTIFY
 * payload, the attachment table for an attachment row. `open*` returns null for anything it cannot authenticate.
 */
export class RealtimeAdapterMessageSeal {
  private readonly key: Buffer;

  constructor(keyBase64: string) {
    this.key = decodeKey(keyBase64);
  }

  sealText(additionalData: string, text: string): string {
    return TEXT_PREFIX + this.seal(additionalData, Buffer.from(text, 'utf8')).toString('base64url');
  }

  openText(additionalData: string, sealed: string): string | null {
    if (!sealed.startsWith(TEXT_PREFIX)) return null;
    const opened = this.open(
      additionalData,
      Buffer.from(sealed.slice(TEXT_PREFIX.length), 'base64url'),
    );
    return opened ? opened.toString('utf8') : null;
  }

  sealBytes(additionalData: string, bytes: Uint8Array): Buffer {
    return Buffer.concat([Buffer.of(BYTES_VERSION), this.seal(additionalData, bytes)]);
  }

  openBytes(additionalData: string, sealed: Uint8Array): Buffer | null {
    if (sealed.length === 0 || sealed[0] !== BYTES_VERSION) return null;
    return this.open(additionalData, Buffer.from(sealed.subarray(1)));
  }

  private seal(additionalData: string, plaintext: Uint8Array): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(additionalData, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  }

  private open(additionalData: string, sealed: Buffer): Buffer | null {
    if (sealed.length < IV_BYTES + TAG_BYTES) return null;
    try {
      const decipher = createDecipheriv(ALGORITHM, this.key, sealed.subarray(0, IV_BYTES), {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(additionalData, 'utf8'));
      decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
      return Buffer.concat([
        decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)),
        decipher.final(),
      ]);
    } catch {
      return null;
    }
  }
}
