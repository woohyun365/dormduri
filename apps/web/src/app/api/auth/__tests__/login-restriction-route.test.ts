import { NextRequest } from 'next/server';
import { AUTH_ACCOUNT_RESTRICTED_CODE } from '@repo/account-contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as postLogin } from '../login/route';

const VALID_LOGIN_BODY = {
  email: 'student@kangwon.ac.kr',
  password: 'pass1234',
  rememberMe: false,
};

function request() {
  return new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(VALID_LOGIN_BODY),
  });
}

function upstreamAnswers(body: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
}

// The service answers the right password of a suspended or banned account with its restriction (AU-R40); the login
// screen says how long it lasts (VL-25), so the BFF passes the restriction on with that code and with no other.
describe('auth login BFF route restriction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' },
    { status: 'SUSPENDED', suspendedUntil: null },
    { status: 'BANNED' },
  ])('passes the restriction %j on with its code and sets no cookie', async (restriction) => {
    upstreamAnswers({
      success: false,
      code: AUTH_ACCOUNT_RESTRICTED_CODE,
      error: '이용이 제한된 계정이에요.',
      userActionable: false,
      restriction,
    });

    const response = await postLogin(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: AUTH_ACCOUNT_RESTRICTED_CODE,
      error: '이용이 제한된 계정이에요.',
      userActionable: false,
      restriction,
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')).toBeUndefined();
  });

  it('keeps a restriction that comes with another failure code from the browser', async () => {
    upstreamAnswers({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
      error: '이메일 또는 비밀번호가 올바르지 않습니다.',
      restriction: { status: 'BANNED' },
    });

    const response = await postLogin(request());

    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
      error: '이메일 또는 비밀번호가 올바르지 않습니다.',
    });
  });
});
