import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
  AUTH_VERIFICATION_GRANT_HEADER,
} from '@repo/account-contract';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST as changePasswordWithEmailCode } from '../change-password/email-code/route';
import { POST as sendChangePasswordCode } from '../send-change-password-code/route';
import { POST as verifyChangePasswordCode } from '../verify-change-password-code/route';

// The email-code password change (AU-R157): the code goes to the signed-in member's own address, so no request
// carries an email. The change grant the code check gives stays in an httpOnly cookie the BFF turns into the grant
// header; the new session's tokens become cookies. Neither reaches the browser's JSON (AU-R69).

const ACCESS_TOKEN = `v1.password-access.${'a'.repeat(43)}`;
const CHANGE_GRANT = `v1.change-password.${'g'.repeat(43)}`;
const NEW_ACCESS_TOKEN = `v1.new-access.${'n'.repeat(43)}`;
const NEW_RENEWAL_TOKEN = `v1.new-renewal.${'r'.repeat(43)}`;
// The development name of the change grant cookie (the test runtime is not production).
const GRANT_COOKIE = 'change-password-grant';

function post(path: string, body?: unknown, grant?: string) {
  const cookies = [`auth-token=${ACCESS_TOKEN}`, ...(grant ? [`${GRANT_COOKIE}=${grant}`] : [])];
  return createBffRequest(path, {
    method: 'POST',
    headers: {
      Cookie: cookies.join('; '),
      'user-agent': 'vitest',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function forwardedHeaders(fetchMock: ReturnType<typeof stubJsonFetch>) {
  return new Headers(firstFetchInit(fetchMock).headers);
}

describe('email-code password change BFF routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('send-change-password-code', () => {
    it('asks with the access cookie as the bearer and no body, and drops a change grant of an earlier code', async () => {
      const fetchMock = stubJsonFetch({ success: true });

      const response = await sendChangePasswordCode(
        post('/api/auth/send-change-password-code', undefined, CHANGE_GRANT),
      );

      expect(firstFetchInput(fetchMock)).toBe(
        'http://localhost:4000/auth/send-change-password-code',
      );
      expect(forwardedHeaders(fetchMock).get('Authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
      expect(firstFetchInit(fetchMock).body).toBeUndefined();
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({ success: true });
      expect(response.cookies.get(GRANT_COOKIE)).toMatchObject({ value: '', maxAge: 0 });
    });

    it('passes a request limit with its wait and the Retry-After header', async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: 'AUTH_CODE_REQUEST_THROTTLED',
              retryAfterSeconds: 24,
            }),
            { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '24' } },
          ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const response = await sendChangePasswordCode(post('/api/auth/send-change-password-code'));

      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('24');
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_CODE_REQUEST_THROTTLED',
        retryAfterSeconds: 24,
      });
    });

    it('passes the API guard 401 with only the safe error fields', async () => {
      stubJsonFetch(
        {
          success: false,
          code: 'UNAUTHENTICATED',
          error: '로그인이 필요합니다.',
          statusCode: 401,
          path: '/auth/send-change-password-code',
        },
        401,
      );

      const response = await sendChangePasswordCode(post('/api/auth/send-change-password-code'));

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'UNAUTHENTICATED',
        error: '로그인이 필요합니다.',
      });
    });

    it.each([
      [403, 'AUTH_RECONSENT_REQUIRED', '약관 재동의가 필요합니다.'],
      [403, 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED', '요청을 수행할 수 없는 계정입니다.'],
    ])(
      'passes the API guard %i (%s) with only the safe error fields',
      async (status, code, error) => {
        stubJsonFetch({ success: false, statusCode: status, code, error, path: '/auth/x' }, status);

        const response = await sendChangePasswordCode(post('/api/auth/send-change-password-code'));

        expect(response.status).toBe(status);
        await expect(response.json()).resolves.toEqual({ success: false, code, error });
      },
    );

    it('passes a session that no longer counts for the change as it is', async () => {
      stubJsonFetch({
        success: false,
        code: 'AUTH_REAUTHENTICATION_REQUIRED',
        error: '다시 로그인한 뒤 시도해주세요.',
        userActionable: true,
      });

      const response = await sendChangePasswordCode(post('/api/auth/send-change-password-code'));

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_REAUTHENTICATION_REQUIRED',
        error: '다시 로그인한 뒤 시도해주세요.',
        userActionable: true,
      });
    });
  });

  describe('verify-change-password-code', () => {
    it('sends the code only, keeps the change grant in an httpOnly cookie and shows only its lifetime', async () => {
      const fetchMock = stubJsonFetch({
        success: true,
        changePasswordGrant: CHANGE_GRANT,
        grantExpiresInSeconds: 900,
      });

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', { code: '123456' }),
      );

      expect(firstFetchInput(fetchMock)).toBe(
        'http://localhost:4000/auth/verify-change-password-code',
      );
      expect(forwardedHeaders(fetchMock).get('Authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
      expect(JSON.parse(String(firstFetchInit(fetchMock).body))).toEqual({ code: '123456' });
      const body = await response.json();
      expect(body).toEqual({ success: true, grantExpiresInSeconds: 900 });
      expect(JSON.stringify(body)).not.toContain(CHANGE_GRANT);
      expect(response.cookies.get(GRANT_COOKIE)).toMatchObject({
        value: CHANGE_GRANT,
        httpOnly: true,
        sameSite: 'strict',
        path: '/',
        maxAge: 900,
      });
    });

    it('refuses a body with anything but the code before asking the service', async () => {
      const fetchMock = stubJsonFetch({ success: true });

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', {
          code: '123456',
          email: 'student@kangwon.ac.kr',
        }),
      );

      expect(fetchMock).not.toHaveBeenCalled();
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        code: 'INVALID_VERIFY_CHANGE_PASSWORD_CODE_REQUEST',
        fieldErrors: { email: 'FORBIDDEN_FIELD' },
      });
    });

    it('passes a wrong code and sets no cookie', async () => {
      stubJsonFetch({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
        error: '인증 코드가 올바르지 않습니다.',
      });

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', { code: '000000' }),
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
        error: '인증 코드가 올바르지 않습니다.',
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });

    it('answers 502 for a success without a bounded grant', async () => {
      stubJsonFetch({ success: true, grantExpiresInSeconds: 900 });

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', { code: '123456' }),
      );

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });

    it('passes the reconsent gate 403 as it is', async () => {
      stubJsonFetch(
        { success: false, code: 'AUTH_RECONSENT_REQUIRED', error: '약관 재동의가 필요합니다.' },
        403,
      );

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', { code: '123456' }),
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_RECONSENT_REQUIRED',
        error: '약관 재동의가 필요합니다.',
      });
    });

    it('passes the API guard 401 and sets no cookie', async () => {
      stubJsonFetch(
        { success: false, code: 'UNAUTHENTICATED', error: '로그인이 필요합니다.' },
        401,
      );

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', { code: '123456' }),
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'UNAUTHENTICATED',
        error: '로그인이 필요합니다.',
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });

    it('passes a session that no longer counts for the change and sets no cookie', async () => {
      stubJsonFetch({
        success: false,
        code: 'AUTH_REAUTHENTICATION_REQUIRED',
        error: '다시 로그인한 뒤 시도해주세요.',
        userActionable: true,
      });

      const response = await verifyChangePasswordCode(
        post('/api/auth/verify-change-password-code', { code: '123456' }),
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_REAUTHENTICATION_REQUIRED',
        error: '다시 로그인한 뒤 시도해주세요.',
        userActionable: true,
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });
  });

  describe('change-password/email-code', () => {
    it('sends the change grant cookie as the grant header, turns the new session into cookies and drops the grant', async () => {
      const fetchMock = stubJsonFetch({
        success: true,
        accessToken: NEW_ACCESS_TOKEN,
        renewalToken: NEW_RENEWAL_TOKEN,
        rememberMe: true,
      });

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }, CHANGE_GRANT),
      );

      expect(firstFetchInput(fetchMock)).toBe(
        'http://localhost:4000/auth/change-password/email-code',
      );
      const headers = forwardedHeaders(fetchMock);
      expect(headers.get('Authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
      expect(headers.get(AUTH_VERIFICATION_GRANT_HEADER)).toBe(CHANGE_GRANT);
      expect(headers.get('cookie')).toBeNull();
      expect(JSON.parse(String(firstFetchInit(fetchMock).body))).toEqual({
        newPassword: 'NewPass1234',
      });
      const body = await response.json();
      expect(body).toEqual({ success: true });
      expect(JSON.stringify(body)).not.toMatch(/new-access|new-renewal|change-password\./);
      expect(response.cookies.get('auth-token')?.value).toBe(NEW_ACCESS_TOKEN);
      expect(response.cookies.get('auth-token')?.httpOnly).toBe(true);
      expect(response.cookies.get(GRANT_COOKIE)).toMatchObject({ value: '', maxAge: 0 });
    });

    it('drops the grant when the change has to start again, and keeps the login cookie as it is', async () => {
      stubJsonFetch({
        success: false,
        code: AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
        error: '인증 코드를 다시 받아 주세요.',
      });

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }, CHANGE_GRANT),
      );

      await expect(response.json()).resolves.toEqual({
        success: false,
        code: AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
        error: '인증 코드를 다시 받아 주세요.',
      });
      expect(response.cookies.get(GRANT_COOKIE)).toMatchObject({ value: '', maxAge: 0 });
      expect(response.cookies.get('auth-token')).toBeUndefined();
    });

    it('keeps the grant for a refused new password, which the member fixes and sends again', async () => {
      stubJsonFetch({
        success: false,
        code: 'AUTH_PASSWORD_UNCHANGED',
        fieldErrors: { newPassword: '지금 비밀번호와 다른 비밀번호를 입력해 주세요.' },
      });

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }, CHANGE_GRANT),
      );

      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_PASSWORD_UNCHANGED',
        fieldErrors: { newPassword: '지금 비밀번호와 다른 비밀번호를 입력해 주세요.' },
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });

    it('sends no grant header without the cookie', async () => {
      const fetchMock = stubJsonFetch({
        success: false,
        code: AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
      });

      await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }),
      );

      expect(forwardedHeaders(fetchMock).get(AUTH_VERIFICATION_GRANT_HEADER)).toBeNull();
    });

    it.each([
      ['the current password', { newPassword: 'NewPass1234', currentPassword: 'OldPass1234' }],
      ['the grant', { newPassword: 'NewPass1234', changePasswordGrant: CHANGE_GRANT }],
    ])('refuses a body with %s before asking the service', async (_what, body) => {
      const fetchMock = stubJsonFetch({ success: true });

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', body, CHANGE_GRANT),
      );

      expect(fetchMock).not.toHaveBeenCalled();
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        code: 'INVALID_CHANGE_PASSWORD_EMAIL_CODE_REQUEST',
      });
    });

    it('passes the API guard 401 without touching the cookies', async () => {
      stubJsonFetch(
        { success: false, code: 'UNAUTHENTICATED', error: '로그인이 필요합니다.' },
        401,
      );

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }, CHANGE_GRANT),
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'UNAUTHENTICATED',
        error: '로그인이 필요합니다.',
      });
      expect(response.cookies.get('auth-token')).toBeUndefined();
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });

    it('keeps the grant for a session that no longer counts, and for a new password the policy refuses', async () => {
      for (const answer of [
        {
          success: false,
          code: 'AUTH_REAUTHENTICATION_REQUIRED',
          error: '다시 로그인한 뒤 시도해주세요.',
          userActionable: true,
        },
        {
          success: false,
          code: 'AUTH_PASSWORD_POLICY_VIOLATION',
          error: '비밀번호 규칙에 맞지 않습니다.',
          fieldErrors: { newPassword: '비밀번호 규칙에 맞지 않습니다.' },
        },
      ]) {
        stubJsonFetch(answer);

        const response = await changePasswordWithEmailCode(
          post(
            '/api/auth/change-password/email-code',
            { newPassword: 'NewPass1234' },
            CHANGE_GRANT,
          ),
        );

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual(answer);
        expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
        expect(response.cookies.get('auth-token')).toBeUndefined();
        vi.unstubAllGlobals();
      }
    });

    it('passes the reconsent gate 403 without touching the cookies', async () => {
      stubJsonFetch(
        { success: false, code: 'AUTH_RECONSENT_REQUIRED', error: '약관 재동의가 필요합니다.' },
        403,
      );

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }, CHANGE_GRANT),
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_RECONSENT_REQUIRED',
        error: '약관 재동의가 필요합니다.',
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
    });

    it('passes a delay of the password hashing with its wait and keeps the grant', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              success: false,
              code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
              retryAfterSeconds: 2,
            }),
            { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '2' } },
          ),
        ),
      );

      const response = await changePasswordWithEmailCode(
        post('/api/auth/change-password/email-code', { newPassword: 'NewPass1234' }, CHANGE_GRANT),
      );

      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('2');
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
        retryAfterSeconds: 2,
      });
      expect(response.cookies.get(GRANT_COOKIE)).toBeUndefined();
      expect(response.cookies.get('auth-token')).toBeUndefined();
    });
  });
});
