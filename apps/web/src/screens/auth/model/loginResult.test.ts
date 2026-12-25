import { AUTH_ACCOUNT_RESTRICTED_CODE } from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import {
  LOGIN_NETWORK_ERROR_MESSAGE,
  LOGIN_SERVER_ERROR_MESSAGE,
  mapLoginResponseToErrorState,
  mapLoginThrownErrorToErrorState,
} from './loginResult';

describe('login-result mapper', () => {
  it('success는 error state를 만들지 않는다', () => {
    expect(mapLoginResponseToErrorState({ success: true }, 'student@kangwon.ac.kr')).toBeNull();
  });

  it('locked response는 lockedEmail과 countdown seconds를 보존한다', () => {
    expect(
      mapLoginResponseToErrorState(
        {
          success: false,
          locked: true,
          remainingSeconds: 300,
          error: '반복된 로그인 실패로 계정이 잠겼어요.',
        },
        'student@kangwon.ac.kr',
      ),
    ).toEqual({
      status: 'locked',
      message: '반복된 로그인 실패로 계정이 잠겼어요.',
      lockedEmail: 'student@kangwon.ac.kr',
      remainingSeconds: 300,
    });
  });

  it('retryAfterSeconds는 throttled state로 매핑한다', () => {
    expect(
      mapLoginResponseToErrorState(
        {
          success: false,
          code: 'TOO_MANY_REQUESTS',
          error: '너무 잦은 요청이에요. 42초 후 다시 시도해 주세요.',
          retryAfterSeconds: 42,
        },
        'student@kangwon.ac.kr',
      ),
    ).toMatchObject({
      status: 'throttled',
      message: '로그인 요청이 반복되어 로그인이 제한됐어요.',
      retryAfterSeconds: 42,
    });
  });

  it('서비스가 틀렸다고 답한 code만 invalid state로 매핑하고 upstream 문구는 쓰지 않는다', () => {
    expect(
      mapLoginResponseToErrorState(
        {
          success: false,
          code: 'AUTH_INVALID_CREDENTIALS',
          error: '계정 존재 여부를 노출하면 안 되는 upstream 문구',
        },
        'student@kangwon.ac.kr',
      ),
    ).toEqual({ status: 'invalid', message: '이메일 또는 비밀번호를 확인해 주세요.' });
  });

  it.each([
    'BFF_RESPONSE_INVALID',
    'AUTH_SERVICE_UNAVAILABLE',
    'INVALID_LOGIN_REQUEST',
    AUTH_ACCOUNT_RESTRICTED_CODE,
    'SOMETHING_ELSE',
    undefined,
  ])('그 밖의 답(code %s)은 generic server error로 매핑한다', (code) => {
    expect(
      mapLoginResponseToErrorState(
        { success: false, ...(code ? { code } : {}), error: 'accessToken=must-not-show' },
        'student@kangwon.ac.kr',
      ),
    ).toEqual({ status: 'server-error', message: LOGIN_SERVER_ERROR_MESSAGE });
  });

  it('throw는 network state로 매핑한다', () => {
    expect(mapLoginThrownErrorToErrorState()).toEqual({
      status: 'network-error',
      message: LOGIN_NETWORK_ERROR_MESSAGE,
    });
  });
});
