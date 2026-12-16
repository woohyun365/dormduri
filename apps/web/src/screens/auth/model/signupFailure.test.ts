import { describe, expect, it } from 'vitest';
import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  type SignupResponse,
} from '@repo/account-contract';
import { signupAcademicCopy, signupCredentialsCopy } from './signupCopy';
import { mapSignupFailure } from './signupFailure';

type Refusal = Extract<SignupResponse, { success: false }>;
// What the service answers is checked by the BFF; one code here is the BFF's own.
const refusal = (fields: object) => mapSignupFailure({ success: false, ...fields } as Refusal);

describe('mapSignupFailure', () => {
  it('goes back to the email for a proof that expired or an address with an account', () => {
    expect(refusal({ code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED' })).toEqual({
      kind: 'verification_expired',
    });
    expect(refusal({ code: 'AUTH_EMAIL_ALREADY_REGISTERED' })).toEqual({
      kind: 'already_registered',
    });
  });

  it('sends an address the beta allowlist refused at the submit back to the first step (AU-R158)', () => {
    expect(refusal({ code: 'AUTH_SIGNUP_NOT_INVITED' })).toEqual({ kind: 'not_invited' });
  });

  it('puts a refused nickname, password and college at their own field and step', () => {
    expect(refusal({ code: 'AUTH_NICKNAME_ALREADY_TAKEN' })).toEqual({
      kind: 'field_error',
      targetStepId: 'ACCOUNT_CREDENTIALS',
      fieldErrors: { nickname: signupCredentialsCopy.nicknameTaken },
    });
    expect(
      refusal({ code: 'AUTH_PASSWORD_POLICY_VIOLATION', error: '다른 비밀번호를 입력해주세요.' }),
    ).toEqual({
      kind: 'field_error',
      targetStepId: 'ACCOUNT_CREDENTIALS',
      fieldErrors: { password: '다른 비밀번호를 입력해주세요.' },
    });
    expect(refusal({ code: 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE' })).toEqual({
      kind: 'field_error',
      targetStepId: 'ACADEMIC_IDENTITY',
      fieldErrors: { collegeCode: signupAcademicCopy.collegeUnavailable },
    });
  });

  it('keeps only the fields signup has from a validation refusal, at the earliest step', () => {
    expect(
      refusal({
        code: 'AUTH_SIGNUP_VALIDATION_FAILED',
        fieldErrors: { birthYear: '출생연도 오류', password: '비밀번호 오류', internal: 'x' },
      }),
    ).toEqual({
      kind: 'field_error',
      targetStepId: 'ACCOUNT_CREDENTIALS',
      fieldErrors: { birthYear: '출생연도 오류', password: '비밀번호 오류' },
    });
  });

  it('carries the wait of a busy service and of the submission limit', () => {
    expect(
      refusal({ code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE, retryAfterSeconds: 1.2 }),
    ).toEqual({ kind: 'capacity', retryAfterSeconds: 2 });
    expect(refusal({ code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED', retryAfterSeconds: 90 })).toEqual({
      kind: 'throttled',
      retryAfterSeconds: 90,
    });
  });

  it('carries the wait of a limit in front of the service too, whatever its code', () => {
    expect(refusal({ code: 'BFF_RESPONSE_INVALID', retryAfterSeconds: 37 })).toEqual({
      kind: 'throttled',
      retryAfterSeconds: 37,
    });
  });

  it('is the plain server failure when the answer names nothing to fix', () => {
    expect(refusal({ code: 'AUTH_SERVICE_UNAVAILABLE' })).toEqual({ kind: 'server' });
    expect(refusal({ code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED' })).toEqual({ kind: 'server' });
    expect(
      refusal({ code: 'AUTH_SIGNUP_VALIDATION_FAILED', fieldErrors: { internal: 'x' } }),
    ).toEqual({ kind: 'server' });
  });
});
