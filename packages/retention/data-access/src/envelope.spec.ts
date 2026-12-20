import { createCipheriv, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  openRetentionEnvelope,
  RetentionEnvelopeKeyUnavailableError,
  sealRetentionEnvelope,
  type RetentionEnvelope,
} from './envelope.js';
import {
  createRetentionOpenKeyring,
  createRetentionSealKey,
  generateRetentionKeyPair,
  parseRetentionOpenKeyEntries,
} from './keys.js';

const aad = Buffer.from('dormduri:retained-vault:v1:NICKNAME_AUDIT_EVENT:event-a');
const identity = (plaintext: unknown) => plaintext;

function keyPairOf(keyVersion: string) {
  const pair = generateRetentionKeyPair();
  return {
    sealKey: createRetentionSealKey({ publicKey: pair.publicKeyBase64, keyVersion }),
    openEntry: { type: 'x25519' as const, keyVersion, privateKeyBase64: pair.privateKeyBase64 },
  };
}

function legacyEnvelope(
  key: Buffer,
  keyVersion: string,
  plaintext: unknown,
  sealedAad: Buffer = aad,
) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(sealedAad);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(plaintext), 'utf8'),
    cipher.final(),
  ]);
  return {
    schemaVersion: 1,
    algorithm: 'aes-256-gcm',
    keyVersion,
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

describe('retention envelope', () => {
  it('공개키로 만든 봉투를 같은 version의 개인키로 열고 봉투에는 평문·key가 없다', () => {
    const { sealKey, openEntry } = keyPairOf('x25519-20261220');
    const envelope = sealRetentionEnvelope({
      sealKey,
      plaintext: { email: 'a@kangwon.ac.kr' },
      aad,
    });

    expect(envelope).toMatchObject({
      schemaVersion: 2,
      algorithm: 'x25519-hkdf-sha256-aes-256-gcm',
      keyVersion: 'x25519-20261220',
    });
    expect(JSON.stringify(envelope)).not.toContain('kangwon');
    expect(
      openRetentionEnvelope({
        keyring: createRetentionOpenKeyring([openEntry]),
        envelope,
        aad,
        parsePlaintext: identity,
      }),
    ).toEqual({ email: 'a@kangwon.ac.kr' });
  });

  it('공개키만 있거나 다른 key 쌍의 개인키로는 열 수 없다', () => {
    const { sealKey } = keyPairOf('x25519-20261220');
    const other = keyPairOf('x25519-20261220');
    const envelope = sealRetentionEnvelope({ sealKey, plaintext: { a: 1 }, aad });

    expect(() =>
      openRetentionEnvelope({
        keyring: createRetentionOpenKeyring([]),
        envelope,
        aad,
        parsePlaintext: identity,
      }),
    ).toThrow(RetentionEnvelopeKeyUnavailableError);
    expect(() =>
      openRetentionEnvelope({
        keyring: createRetentionOpenKeyring([other.openEntry]),
        envelope,
        aad,
        parsePlaintext: identity,
      }),
    ).toThrow();
  });

  it('본문·tag·임시 공개키·key version·AAD가 바뀐 봉투는 거부한다', () => {
    const { sealKey, openEntry } = keyPairOf('x25519-20261220');
    const keyring = createRetentionOpenKeyring([
      openEntry,
      { ...keyPairOf('x25519-20261221').openEntry },
    ]);
    const envelope = sealRetentionEnvelope({ sealKey, plaintext: { a: 1 }, aad });
    const flip = (value: string) => {
      const bytes = Buffer.from(value, 'base64');
      bytes[0] = bytes[0]! ^ 1;
      return bytes.toString('base64');
    };
    const tampered: RetentionEnvelope[] = [
      { ...envelope, ciphertext: flip(envelope.ciphertext) },
      { ...envelope, authTag: flip(envelope.authTag) },
      { ...envelope, ephemeralPublicKey: keyPairOf('x').sealKey.publicKeyRaw.toString('base64') },
      { ...envelope, keyVersion: 'x25519-20261221' },
    ];
    for (const candidate of tampered) {
      expect(() =>
        openRetentionEnvelope({ keyring, envelope: candidate, aad, parsePlaintext: identity }),
      ).toThrow();
    }
    expect(() =>
      openRetentionEnvelope({
        keyring,
        envelope,
        aad: Buffer.from('dormduri:retained-vault:v1:NICKNAME_AUDIT_EVENT:event-b'),
        parsePlaintext: identity,
      }),
    ).toThrow();
  });

  it('key를 바꾼 뒤에도 옛 version 봉투와 새 version 봉투를 각각 연다', () => {
    const previous = keyPairOf('x25519-20261220');
    const next = keyPairOf('x25519-20271220');
    const oldEnvelope = sealRetentionEnvelope({
      sealKey: previous.sealKey,
      plaintext: { n: 'old' },
      aad,
    });
    const newEnvelope = sealRetentionEnvelope({
      sealKey: next.sealKey,
      plaintext: { n: 'new' },
      aad,
    });
    const keyring = createRetentionOpenKeyring([previous.openEntry, next.openEntry]);

    expect(keyring.versions()).toEqual(['x25519-20261220', 'x25519-20271220']);
    expect(
      [oldEnvelope, newEnvelope].map((envelope) =>
        openRetentionEnvelope({ keyring, envelope, aad, parsePlaintext: identity }),
      ),
    ).toEqual([{ n: 'old' }, { n: 'new' }]);
  });

  it('옛 대칭 봉투(schema version 1)는 복호 전용 항목으로만 연다', () => {
    const legacyKey = Buffer.alloc(32, 13);
    const envelope = legacyEnvelope(legacyKey, 'local-v1', { event: { id: 'event-a' } });
    const keyring = createRetentionOpenKeyring([
      {
        type: 'legacy-aes-256-gcm',
        keyVersion: 'local-v1',
        keyBase64: legacyKey.toString('base64'),
      },
    ]);

    expect(openRetentionEnvelope({ keyring, envelope, aad, parsePlaintext: identity })).toEqual({
      event: { id: 'event-a' },
    });
    expect(() =>
      openRetentionEnvelope({
        keyring: createRetentionOpenKeyring([]),
        envelope,
        aad,
        parsePlaintext: identity,
      }),
    ).toThrow(RetentionEnvelopeKeyUnavailableError);
  });

  it('옛 대칭 봉투는 지금 접두로 다시 만든 aad가 아니라 행에 저장된 aad로 연다', () => {
    // A chat body row stored before the aad prefix changed: only the row's own aad opens it.
    const legacyKey = Buffer.alloc(32, 14);
    const storedAad = Buffer.from('legacy-service:chat-message-body:v1:message-1');
    const envelope = legacyEnvelope(
      legacyKey,
      'local-v1',
      { body: '접두 변경 전 원문' },
      storedAad,
    );
    const keyring = createRetentionOpenKeyring([
      {
        type: 'legacy-aes-256-gcm',
        keyVersion: 'local-v1',
        keyBase64: legacyKey.toString('base64'),
      },
    ]);

    expect(
      openRetentionEnvelope({ keyring, envelope, aad: storedAad, parsePlaintext: identity }),
    ).toEqual({ body: '접두 변경 전 원문' });
    expect(() =>
      openRetentionEnvelope({
        keyring,
        envelope,
        aad: Buffer.from('dormduri:chat-message-body:v1:message-1'),
        parsePlaintext: identity,
      }),
    ).toThrow();
  });

  it('같은 version 이름이 두 번(두 종류 포함) 있거나 모양이 틀린 key 목록은 거부한다', () => {
    const { openEntry } = keyPairOf('local-v1');
    expect(() =>
      createRetentionOpenKeyring([
        openEntry,
        {
          type: 'legacy-aes-256-gcm',
          keyVersion: 'local-v1',
          keyBase64: Buffer.alloc(32).toString('base64'),
        },
      ]),
    ).toThrow('appears more than once');
    expect(() => createRetentionOpenKeyring([openEntry, openEntry])).toThrow(
      'appears more than once',
    );
    expect(() => parseRetentionOpenKeyEntries([{ type: 'rsa', keyVersion: 'v1' }])).toThrow(
      'open key entries invalid',
    );
    expect(() =>
      createRetentionSealKey({ publicKey: Buffer.alloc(16).toString('base64'), keyVersion: 'v1' }),
    ).toThrow('public key must be 32 bytes');
    expect(() =>
      createRetentionSealKey({
        publicKey: generateRetentionKeyPair().publicKeyBase64,
        keyVersion: 'version with space',
      }),
    ).toThrow('key version');
    expect(parseRetentionOpenKeyEntries([openEntry])).toEqual([openEntry]);
  });
});
