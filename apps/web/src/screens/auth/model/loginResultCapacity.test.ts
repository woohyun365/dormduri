import { AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE } from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import { loginCopy } from './loginCopy';
import { LOGIN_SERVER_ERROR_MESSAGE, mapLoginResponseToErrorState } from './loginResult';

// VL-22: password hashing over capacity answers 503 with the time to try again.
describe('login capacity result', () => {
  it('keeps the time to try again apart from the repeated-request limit', () => {
    expect(
      mapLoginResponseToErrorState(
        {
          success: false,
          code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
          retryAfterSeconds: 2.4,
        },
        'student@kangwon.ac.kr',
      ),
    ).toEqual({ status: 'capacity', message: loginCopy.capacity, retryAfterSeconds: 3 });
  });

  it('is a server error when no time to try again comes with it', () => {
    expect(
      mapLoginResponseToErrorState(
        { success: false, code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE },
        'student@kangwon.ac.kr',
      ),
    ).toEqual({ status: 'server-error', message: LOGIN_SERVER_ERROR_MESSAGE });
  });
});
