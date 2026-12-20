import { describe, expect, it } from 'vitest';
import {
  createRetentionIdentityHmacKey,
  retainedAnonymizedActorKey,
  retainedEmailHash,
  retainedPayloadDigest,
} from './hmac.js';

// Fixed vectors: HMAC-SHA256 with the key 32 × 0x07 over the purpose prefix and the value.
const hmacKey = createRetentionIdentityHmacKey({
  key: Buffer.alloc(32, 7),
  keyVersion: 'hmac-test-v1',
});

describe('retention identity HMAC', () => {
  it('emailHash는 계정 contract 정규화 뒤 email 용도 접두로 만든 64자 hex다', () => {
    const expected = '81fc81970e4b057885e0637977458d8f4e94d07ce53f0f941071aacfff580753';
    expect(retainedEmailHash(hmacKey, 'retained.user@kangwon.ac.kr')).toBe(expected);
    expect(retainedEmailHash(hmacKey, ' Retained.User@Kangwon.AC.KR ')).toBe(expected);
  });

  it('anonymizedActorKey는 사용자 id·탈퇴 시각 HMAC의 앞 24자다', () => {
    expect(
      retainedAnonymizedActorKey(hmacKey, 'user-hmac', new Date('2026-05-12T00:00:00.000Z')),
    ).toBe('e6856affdf7ad5e09ea8341b');
  });

  it('payloadDigest는 key 순서와 무관한 64자 hex이고 용도마다 값이 다르다', () => {
    const expected = 'c5bde34c834ba8a39810826ad6daa0fb74f3ca4611acb34ab6c410a6c57144c8';
    expect(retainedPayloadDigest(hmacKey, { b: 'x', a: 1 })).toBe(expected);
    expect(retainedPayloadDigest(hmacKey, { a: 1, b: 'x' })).toBe(expected);
    expect(retainedPayloadDigest(hmacKey, 'retained.user@kangwon.ac.kr')).not.toBe(
      retainedEmailHash(hmacKey, 'retained.user@kangwon.ac.kr'),
    );
  });

  it('다른 key는 다른 값을 내고 32 byte보다 짧은 key와 틀린 판 이름은 거부한다', () => {
    const other = createRetentionIdentityHmacKey({
      key: Buffer.alloc(32, 8),
      keyVersion: 'hmac-test-v2',
    });
    expect(retainedEmailHash(other, 'retained.user@kangwon.ac.kr')).not.toBe(
      retainedEmailHash(hmacKey, 'retained.user@kangwon.ac.kr'),
    );
    expect(() =>
      createRetentionIdentityHmacKey({ key: Buffer.alloc(16, 1), keyVersion: 'v1' }),
    ).toThrow('at least 32 bytes');
    expect(() =>
      createRetentionIdentityHmacKey({ key: Buffer.alloc(32, 1), keyVersion: '' }),
    ).toThrow('key version');
  });
});
