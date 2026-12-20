import {
  createRetentionOpenKeyring,
  createRetentionSealKey,
  generateRetentionKeyPair,
  openRetentionEnvelope,
  type RetentionOpenKeyring,
  type RetentionSealKey,
} from '@repo/retention-data-access';

// The user API only seals with public keys. Integration tests generate a key pair per purpose, hand the public half to
// the API and keep the private half here to open what the API stored (the backoffice does this in production).
export interface RetentionTestKey {
  readonly keyVersion: string;
  readonly publicKeyBase64: string;
  readonly privateKeyBase64: string;
  readonly sealKey: RetentionSealKey;
}

export function createRetentionTestKey(keyVersion: string): RetentionTestKey {
  const pair = generateRetentionKeyPair();
  return {
    keyVersion,
    ...pair,
    sealKey: createRetentionSealKey({ publicKey: pair.publicKeyBase64, keyVersion }),
  };
}

export function createRetentionTestOpenKeyring(
  keys: readonly RetentionTestKey[],
): RetentionOpenKeyring {
  return createRetentionOpenKeyring(
    keys.map((key) => ({
      type: 'x25519' as const,
      keyVersion: key.keyVersion,
      privateKeyBase64: key.privateKeyBase64,
    })),
  );
}

/** Opens one stored vault object with its row aad and the target's payload parser. */
export function openRetainedVaultObjectForTest<T>(
  keyring: RetentionOpenKeyring,
  object: { encryptedPayload: unknown; aad: string },
  parsePlaintext: (plaintext: unknown) => T,
): T {
  return openRetentionEnvelope({
    keyring,
    envelope: object.encryptedPayload,
    aad: Buffer.from(object.aad),
    parsePlaintext,
  });
}
