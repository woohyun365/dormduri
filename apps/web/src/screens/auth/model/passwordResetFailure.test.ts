import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_RESET_RESTART_REQUIRED_CODE,
} from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import { newPasswordRefusalCopy } from '@/screens/ui/model/formCopy';
import { mapPasswordResetFailure } from './passwordResetFailure';

const refusal = { success: false, error: '요청 실패' };

describe('mapPasswordResetFailure', () => {
  it('starts again when the code check no longer counts', () => {
    expect(mapPasswordResetFailure({ ...refusal, code: AUTH_RESET_RESTART_REQUIRED_CODE })).toEqual(
      { kind: 'restart' },
    );
  });

  it.each([
    ['AUTH_PASSWORD_UNCHANGED', newPasswordRefusalCopy.unchanged],
    ['AUTH_PASSWORD_POLICY_VIOLATION', newPasswordRefusalCopy.policy],
    ['A_CODE_TO_COME', newPasswordRefusalCopy.policy],
  ])('puts the reason of %s at the password field', (code, newPassword) => {
    expect(
      mapPasswordResetFailure({
        ...refusal,
        code,
        fieldErrors: { newPassword: '다른 비밀번호' },
      }),
    ).toEqual({ kind: 'refused', newPassword });
  });

  it('keeps the wait of the password-hash capacity and of too many requests', () => {
    expect(
      mapPasswordResetFailure({
        ...refusal,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        retryAfterSeconds: 2,
      }),
    ).toEqual({ kind: 'capacity', retryAfterSeconds: 2 });
    expect(
      mapPasswordResetFailure({ ...refusal, code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 41 }),
    ).toEqual({ kind: 'throttled', retryAfterSeconds: 41 });
  });

  it.each([
    ['a capacity answer without a wait', AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE],
    ['an unknown code', 'BFF_RESPONSE_INVALID'],
  ])('says the server failed for %s', (_name, code) => {
    expect(mapPasswordResetFailure({ ...refusal, code })).toEqual({ kind: 'server' });
  });
});
