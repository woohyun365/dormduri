import { describe, expect, it } from 'vitest';
import { AuthMailEnvelopeReader } from './auth-mail-envelope-reader.service.js';
import { AuthMailEnvelopeWriter } from './auth-mail-envelope-writer.service.js';

const settings = {
  mailEnvelopeEncryptionKeyBase64: 'dGVzdC1hdXRoLW1haWwtZW52ZWxvcGUta2V5LTMyYng=',
  mailEnvelopeKeyVersion: 'test-v1',
};

describe('auth mail envelope', () => {
  it('email과 code를 AES-GCM envelope로 암호화하고 같은 key version으로만 복호화한다', () => {
    const writer = new AuthMailEnvelopeWriter(settings as never);
    const reader = new AuthMailEnvelopeReader(settings as never);
    const encrypted = writer.encrypt({
      schemaVersion: 1,
      mailKind: 'PASSWORD_RESET_VERIFICATION',
      email: 'student@kangwon.ac.kr',
      code: '123456',
      expiresInSeconds: 600,
    });

    expect(Buffer.from(encrypted.payloadCiphertext).toString('utf8')).not.toContain(
      'student@kangwon.ac.kr',
    );
    expect(reader.decrypt(encrypted)).toEqual({
      schemaVersion: 1,
      mailKind: 'PASSWORD_RESET_VERIFICATION',
      email: 'student@kangwon.ac.kr',
      code: '123456',
      expiresInSeconds: 600,
    });
  });

  it('ciphertext가 변조되면 인증 태그 검증으로 복호화를 거절한다', () => {
    const writer = new AuthMailEnvelopeWriter(settings as never);
    const reader = new AuthMailEnvelopeReader(settings as never);
    const encrypted = writer.encrypt({
      schemaVersion: 1,
      mailKind: 'PASSWORD_CHANGED',
      email: 'student@kangwon.ac.kr',
    });
    encrypted.payloadCiphertext[0] = (encrypted.payloadCiphertext[0] ?? 0) ^ 1;

    expect(() => reader.decrypt(encrypted)).toThrow();
  });

  describe('개정 안내 envelope', () => {
    const notice = {
      schemaVersion: 1,
      mailKind: 'LEGAL_REVISION_NOTICE',
      email: 'student@kangwon.ac.kr',
      legalVersionId: 'legal-version-1',
      documentKind: 'PRIVACY_POLICY',
      appliesFrom: '2026-08-01',
      changeSummary: '보관 기간을 바꿉니다.',
    } as const;

    it('판 id·문서 종류·적용일·변경 요약을 암호화해 그대로 돌려준다', () => {
      const writer = new AuthMailEnvelopeWriter(settings as never);
      const reader = new AuthMailEnvelopeReader(settings as never);
      const encrypted = writer.encrypt(notice);

      expect(Buffer.from(encrypted.payloadCiphertext).toString('utf8')).not.toContain(
        'student@kangwon.ac.kr',
      );
      expect(reader.decrypt(encrypted)).toEqual(notice);
    });

    it.each([
      ['판 id가 없음', { legalVersionId: undefined }],
      ['모르는 문서 종류', { documentKind: 'COOKIE_POLICY' }],
      ['적용일이 YYYY-MM-DD가 아님', { appliesFrom: '2026-8-1' }],
      ['변경 요약이 글이 아님', { changeSummary: 42 }],
    ])('%s이면 해석을 거절한다', (_name, change) => {
      const writer = new AuthMailEnvelopeWriter(settings as never);
      const reader = new AuthMailEnvelopeReader(settings as never);
      const encrypted = writer.encrypt({ ...notice, ...change } as never);

      expect(() => reader.decrypt(encrypted)).toThrow('[AuthMailEnvelopeReader] invalid payload');
    });
  });
});
