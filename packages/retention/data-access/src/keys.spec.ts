import { describe, expect, it } from 'vitest';
import {
  generateRetentionKeyPair,
  parseRetentionOpenKeyrings,
  RETENTION_KEY_PURPOSES,
} from './keys.js';

const entry = (keyVersion: string) => ({
  type: 'x25519',
  keyVersion,
  privateKeyBase64: generateRetentionKeyPair().privateKeyBase64,
});
const everyPurpose = () =>
  Object.fromEntries(
    RETENTION_KEY_PURPOSES.map((purpose): [string, unknown] => [purpose, [entry('x25519-a')]]),
  );

describe('용도별 개인키 목록', () => {
  it('용도마다 같은 version 이름의 다른 개인키를 갖고 옛 대칭 key를 함께 둔다', () => {
    const keyrings = parseRetentionOpenKeyrings({
      ...everyPurpose(),
      CHAT_BODY: [
        entry('x25519-a'),
        {
          type: 'legacy-aes-256-gcm',
          keyVersion: 'local-v1',
          keyBase64: Buffer.alloc(32, 1).toString('base64'),
        },
      ],
    });
    const identity = keyrings.IDENTITY.x25519('x25519-a');
    const chat = keyrings.CHAT_BODY.x25519('x25519-a');
    expect(identity?.publicKeyRaw.equals(chat!.publicKeyRaw)).toBe(false);
    expect(keyrings.CHAT_BODY.versions()).toEqual(['local-v1', 'x25519-a']);
    expect(keyrings.IDENTITY.legacy('local-v1')).toBeNull();
  });

  it('용도가 빠지거나 비었거나 모르는 용도가 있으면 거부하고 값은 오류에 넣지 않는다', () => {
    const complete = everyPurpose();
    const withoutIdentity = Object.fromEntries(
      Object.entries(complete).filter(([purpose]) => purpose !== 'IDENTITY'),
    );
    for (const value of [
      withoutIdentity,
      { ...complete, MATCH_HISTORY: [] },
      { ...complete, SECRET_VALUE: [entry('x25519-a')] },
      [entry('x25519-a')],
      null,
    ]) {
      expect(() => parseRetentionOpenKeyrings(value)).toThrow(/^\[retention-keys\]/u);
    }
    expect(() =>
      parseRetentionOpenKeyrings({ ...complete, SECRET_VALUE: [entry('x25519-a')] }),
    ).not.toThrow(/SECRET_VALUE/u);
  });
});
