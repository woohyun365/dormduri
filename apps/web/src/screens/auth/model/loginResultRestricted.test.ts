import { AUTH_ACCOUNT_RESTRICTED_CODE } from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import { loginCopy } from './loginCopy';
import { LOGIN_SERVER_ERROR_MESSAGE, mapLoginResponseToErrorState } from './loginResult';

const email = 'student@kangwon.ac.kr';
const restricted = (restriction: unknown) =>
  mapLoginResponseToErrorState(
    {
      success: false,
      code: AUTH_ACCOUNT_RESTRICTED_CODE,
      error: '이용이 제한된 계정이에요.',
      restriction,
    } as Parameters<typeof mapLoginResponseToErrorState>[0],
    email,
  );

// A suspended or banned account answers the right password with its restriction (AU-R40) when the API makes no restricted
// session. The screen says that it is restricted; until when is the restriction's page (screens/safety
// model/restriction.ts). A wrong password never gets here: the service answers it like any account.
describe('restricted login result', () => {
  it.each([
    [
      'a suspension until a time',
      { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' },
    ],
    ['a suspension without an end', { status: 'SUSPENDED', suspendedUntil: null }],
    ['a ban', { status: 'BANNED' }],
  ])('tells %s as a restricted account', (_name, restriction) => {
    expect(restricted(restriction)).toEqual({
      status: 'restricted',
      message: loginCopy.restricted,
    });
  });

  it.each([
    ['no restriction', undefined],
    ['an unknown state', { status: 'DELETED' }],
    ['a suspension without its end field', { status: 'SUSPENDED' }],
    ['a suspension end that is not a time', { status: 'SUSPENDED', suspendedUntil: 'tomorrow' }],
    ['a ban with an end', { status: 'BANNED', suspendedUntil: null }],
  ])('is the server sentence with %s', (_name, restriction) => {
    expect(restricted(restriction)).toEqual({
      status: 'server-error',
      message: LOGIN_SERVER_ERROR_MESSAGE,
    });
  });

  it('keeps the restriction to its own code', () => {
    expect(
      mapLoginResponseToErrorState(
        {
          success: false,
          code: 'AUTH_INVALID_CREDENTIALS',
          restriction: { status: 'BANNED' },
        },
        email,
      ),
    ).toEqual({ status: 'invalid', message: loginCopy.invalidCredentials });
  });
});
