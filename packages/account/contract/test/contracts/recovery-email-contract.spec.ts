import { describe, expect, it } from 'vitest';
import {
  AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE,
  AUTH_RECOVERY_EMAIL_IN_USE_CODE,
  AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE,
  AUTH_VERIFICATION_CODE_INVALID_CODE,
  findEmailCodeRequestSchema,
  findEmailCodeResponseSchema,
  findEmailVerifyRequestSchema,
  findEmailVerifyResponseSchema,
  recoveryEmailCodeRequestSchema,
  recoveryEmailCodeResponseSchema,
  recoveryEmailDeleteResponseSchema,
  recoveryEmailSaveRequestSchema,
  recoveryEmailSaveResponseSchema,
  recoveryEmailStatusResponseSchema,
} from '@repo/account-contract';

const OUTSIDE = 'member@example.com';
const SCHOOL = 'student@kangwon.ac.kr';

describe('recovery email and find email contract (account-recovery D-K3·D-K5·D-K8)', () => {
  // 학교 주소·로그인 이메일·다른 계정 주소 거절은 서버 판정이라 contract는 형식만 본다.
  it.each([
    ['recovery email code', recoveryEmailCodeRequestSchema, {}],
    ['recovery email save', recoveryEmailSaveRequestSchema, { code: '123456' }],
    ['find email code', findEmailCodeRequestSchema, {}],
    ['find email verify', findEmailVerifyRequestSchema, { code: '123456' }],
  ] as const)('%s 요청은 주소 형식만 보고 학교 domain을 거르지 않는다', (_route, schema, rest) => {
    for (const email of [OUTSIDE, SCHOOL, '  Member@Example.COM ']) {
      const parsed = schema.safeParse({ ...rest, email });
      expect(parsed.success, email).toBe(true);
      expect(parsed.data?.email, email).toBe(email.trim().toLowerCase());
    }
    for (const email of ['', 'member@', 'mem ber@example.com']) {
      expect(schema.safeParse({ ...rest, email }).success, email).toBe(false);
    }
    expect(schema.safeParse({ ...rest, email: OUTSIDE, userId: 'other' }).success).toBe(false);
  });

  it('복구 이메일 코드 요청의 동의 값은 true만 받고, 빠질 수 있다(처음 등록인지는 서버 판정)', () => {
    expect(recoveryEmailCodeRequestSchema.safeParse({ email: OUTSIDE }).success).toBe(true);
    expect(
      recoveryEmailCodeRequestSchema.safeParse({ email: OUTSIDE, consent: true }).success,
    ).toBe(true);
    for (const consent of [false, 'true', 1, null]) {
      expect(
        recoveryEmailCodeRequestSchema.safeParse({ email: OUTSIDE, consent }).success,
        String(consent),
      ).toBe(false);
    }
  });

  it('코드 확인 요청은 여섯 자리 숫자 코드만 받는다', () => {
    for (const schema of [recoveryEmailSaveRequestSchema, findEmailVerifyRequestSchema]) {
      expect(schema.safeParse({ email: OUTSIDE, code: ' 123456 ' }).data?.code).toBe('123456');
      for (const code of ['12345', '1234567', 'abcdef', '']) {
        expect(schema.safeParse({ email: OUTSIDE, code }).success, code).toBe(false);
      }
    }
  });

  it('등록 상태 읽기는 NONE 또는 등록한 주소 하나만 답한다', () => {
    expect(recoveryEmailStatusResponseSchema.safeParse({ status: 'NONE' }).success).toBe(true);
    expect(
      recoveryEmailStatusResponseSchema.safeParse({ status: 'REGISTERED', email: OUTSIDE }).success,
    ).toBe(true);
    expect(recoveryEmailStatusResponseSchema.safeParse({ status: 'REGISTERED' }).success).toBe(
      false,
    );
    expect(
      recoveryEmailStatusResponseSchema.safeParse({ status: 'NONE', email: OUTSIDE }).success,
    ).toBe(false);
    expect(
      recoveryEmailStatusResponseSchema.safeParse({ status: 'PENDING', email: OUTSIDE }).success,
    ).toBe(false);
  });

  it('복구 이메일 코드 요청 실패는 학교 주소·동의 빠짐 두 code만 받는다', () => {
    expect(recoveryEmailCodeResponseSchema.safeParse({ success: true }).success).toBe(true);
    for (const code of [
      AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE,
      AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE,
    ]) {
      expect(
        recoveryEmailCodeResponseSchema.safeParse({
          success: false,
          code,
          error: '문장',
          userActionable: true,
        }).success,
        code,
      ).toBe(true);
    }
    expect(
      recoveryEmailCodeResponseSchema.safeParse({
        success: false,
        code: AUTH_RECOVERY_EMAIL_IN_USE_CODE,
      }).success,
    ).toBe(false);
    expect(recoveryEmailCodeResponseSchema.safeParse({ success: false }).success).toBe(false);
  });

  it('저장 결과는 저장한 주소와 바꾸기 여부, 실패는 틀린 코드·동의 빠짐·다른 계정 주소 세 code다', () => {
    expect(
      recoveryEmailSaveResponseSchema.safeParse({ success: true, email: OUTSIDE, replaced: false })
        .success,
    ).toBe(true);
    expect(
      recoveryEmailSaveResponseSchema.safeParse({ success: true, email: OUTSIDE }).success,
    ).toBe(false);
    for (const code of [
      AUTH_VERIFICATION_CODE_INVALID_CODE,
      AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE,
      AUTH_RECOVERY_EMAIL_IN_USE_CODE,
    ]) {
      expect(
        recoveryEmailSaveResponseSchema.safeParse({ success: false, code }).success,
        code,
      ).toBe(true);
    }
    expect(
      recoveryEmailSaveResponseSchema.safeParse({
        success: false,
        code: AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE,
      }).success,
    ).toBe(false);
  });

  it('지우기는 등록이 없어도 같은 성공 하나다', () => {
    expect(recoveryEmailDeleteResponseSchema.safeParse({ success: true }).success).toBe(true);
    expect(recoveryEmailDeleteResponseSchema.safeParse({ success: false }).success).toBe(false);
  });

  // 등록된 주소인지 알 수 없도록 찾기 code 요청은 한 가지 성공만 답한다(C3, AU-R64와 같은 원칙).
  it('찾기 code 요청 응답은 등록 여부를 담을 칸이 없는 성공 하나다', () => {
    expect(findEmailCodeResponseSchema.safeParse({ success: true }).success).toBe(true);
    for (const extra of [
      { registered: true },
      { code: 'AUTH_RECOVERY_EMAIL_NOT_FOUND' },
      { error: '없음' },
    ]) {
      expect(findEmailCodeResponseSchema.safeParse({ success: true, ...extra }).success).toBe(
        false,
      );
    }
    expect(findEmailCodeResponseSchema.safeParse({ success: false }).success).toBe(false);
  });

  it('찾기 확인은 맞으면 로그인 이메일, 틀리면 등록 여부와 상관없는 틀린 코드 하나다', () => {
    expect(
      findEmailVerifyResponseSchema.safeParse({ success: true, loginEmail: SCHOOL }).success,
    ).toBe(true);
    expect(findEmailVerifyResponseSchema.safeParse({ success: true }).success).toBe(false);
    expect(
      findEmailVerifyResponseSchema.safeParse({
        success: false,
        code: AUTH_VERIFICATION_CODE_INVALID_CODE,
        error: '인증 코드가 올바르지 않습니다.',
        userActionable: true,
      }).success,
    ).toBe(true);
    for (const code of ['AUTH_RECOVERY_EMAIL_NOT_FOUND', AUTH_RECOVERY_EMAIL_IN_USE_CODE]) {
      expect(findEmailVerifyResponseSchema.safeParse({ success: false, code }).success, code).toBe(
        false,
      );
    }
    expect(
      findEmailVerifyResponseSchema.safeParse({
        success: false,
        code: AUTH_VERIFICATION_CODE_INVALID_CODE,
        loginEmail: SCHOOL,
      }).success,
    ).toBe(false);
  });
});
