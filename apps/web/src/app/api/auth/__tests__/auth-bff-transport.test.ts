import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST as postLogin } from '../login/route';
import { POST as postLogout } from '../logout/route';
import { POST as postRenewSession } from '../renew-session/route';
import { POST as postResetPassword } from '../reset-password/route';
import { POST as resolveSession } from '../session/resolve/route';
import { POST as postSignup } from '../signup/route';
import { POST as postValidateSignupNickname } from '../signup/validate-nickname/route';

const ACCESS_TOKEN = `v1.session-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.session-renewal.${'b'.repeat(43)}`;
const NEXT_ACCESS_TOKEN = `v1.session-next-access.${'c'.repeat(43)}`;
const NEXT_RENEWAL_TOKEN = `v1.session-next-renewal.${'d'.repeat(43)}`;
const SIGNUP_GRANT = `v1.signup-code.${'s'.repeat(43)}`;
const FORGED_GRANT = `v1.signup-code.${'f'.repeat(43)}`;
const RESET_GRANT = `v1.reset-code.${'g'.repeat(43)}`;

const SESSION_USER = {
  id: 'user-1',
  email: 'student@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'M',
  campus: 'CHUNCHEON',
};

const VALID_SIGNUP_BODY = {
  email: 'student@kangwon.ac.kr',
  password: 'pass1234',
  nickname: '테스터',
  gender: 'M',
  campus: 'CHUNCHEON',
  collegeCode: 'CHUNCHEON_IT',
  birthYear: 2001,
  legalAcceptances: {
    termsVersionId: 'terms-2026-06-22',
    personalDataConsentVersionId: 'personal-data-2026-06-22',
    ageNoticeVersionId: 'age-2026-06-22',
    privacyPolicyVersionIdShown: 'privacy-2026-06-22',
  },
};

const EMAIL_VERIFICATION_REQUIRED = {
  success: false,
  code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
  error: '학교 이메일 인증이 필요합니다.',
  userActionable: true,
};

function post(
  path: string,
  input: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'user-agent': 'vitest',
      ...(input.cookie ? { cookie: input.cookie } : {}),
      ...input.headers,
    },
    ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
  });
}

function setCookie(response: Response, name: string): string | undefined {
  return response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
}

function cookieAttributes(line: string | undefined): string[] {
  return (line ?? '')
    .split(';')
    .slice(1)
    .map((attribute) => attribute.trim().toLowerCase());
}

function stubPendingFetch() {
  const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('aborted', 'AbortError'));
      });
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('auth BFF transport guarantees', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('email 인증 grant 없이 부른 가입 단계(AC-R11)', () => {
    it.each([
      {
        name: 'signup/validate-nickname',
        handler: postValidateSignupNickname,
        upstreamPath: '/auth/signup/validate-nickname',
        body: { nickname: '테스터' },
      },
      {
        name: 'signup',
        handler: postSignup,
        upstreamPath: '/auth/signup',
        body: VALID_SIGNUP_BODY,
      },
    ])(
      '$name 단계는 caller가 보낸 grant header를 넘기지 않고 API 거절을 auth cookie 없이 전달한다',
      async ({ name, handler, upstreamPath, body }) => {
        const fetchMock = stubJsonFetch(EMAIL_VERIFICATION_REQUIRED, 401);

        const response = await handler(
          post(`/api/auth/${name}`, {
            body,
            headers: { 'X-Auth-Verification-Grant': FORGED_GRANT },
          }),
        );

        expect(firstFetchInput(fetchMock)).toBe(`http://localhost:4000${upstreamPath}`);
        expect(
          new Headers(firstFetchInit(fetchMock).headers).has('x-auth-verification-grant'),
          'upstream grant header',
        ).toBe(false);
        expect(response.status).toBe(401);
        await expect(response.json()).resolves.toMatchObject({
          success: false,
          code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
        });
        expect(setCookie(response, 'auth-token')).toBeUndefined();
        expect(setCookie(response, 'auth-renewal-token')).toBeUndefined();
      },
    );
  });

  it('가입 성공은 token을 cookie로만 넘기고 browser JSON에 싣지 않으며 no-store로 답한다(AU-R91·AU-R102)', async () => {
    stubJsonFetch({
      success: true,
      accessToken: ACCESS_TOKEN,
      renewalToken: RENEWAL_TOKEN,
      rememberMe: false,
      user: SESSION_USER,
    });

    const response = await postSignup(
      post('/api/auth/signup', {
        body: VALID_SIGNUP_BODY,
        cookie: `signup-verification-grant=${SIGNUP_GRANT}`,
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.text();
    expect(body).not.toContain(ACCESS_TOKEN);
    expect(body).not.toContain(RENEWAL_TOKEN);
    expect(body).not.toMatch(/token|rememberMe/i);
    expect(response.cookies.get('auth-token')?.value).toBe(ACCESS_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(RENEWAL_TOKEN);
  });

  describe('auth 응답은 cache하지 않는다(AU-R91)', () => {
    it.each([
      {
        name: 'session/resolve 인증됨',
        run: () => {
          stubJsonFetch({ authenticated: true, user: SESSION_USER });
          return resolveSession(
            post('/api/auth/session/resolve', { cookie: `auth-token=${ACCESS_TOKEN}` }),
          );
        },
        status: 200,
      },
      {
        name: 'session/resolve cookie 없음',
        run: () => resolveSession(post('/api/auth/session/resolve')),
        status: 200,
      },
      {
        name: 'renew-session 성공',
        run: () => {
          stubJsonFetch({
            success: true,
            accessToken: NEXT_ACCESS_TOKEN,
            renewalToken: NEXT_RENEWAL_TOKEN,
            rememberMe: false,
          });
          return postRenewSession(
            post('/api/auth/renew-session', { cookie: `auth-renewal-token=${RENEWAL_TOKEN}` }),
          );
        },
        status: 200,
      },
      {
        name: 'renew-session renewal cookie 없음',
        run: () => postRenewSession(post('/api/auth/renew-session')),
        status: 200,
      },
      {
        name: 'logout',
        run: () => {
          stubJsonFetch({ success: true });
          return postLogout(
            post('/api/auth/logout', {
              cookie: `auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`,
            }),
          );
        },
        status: 200,
      },
    ])('$name 응답은 Cache-Control no-store다', async ({ run, status }) => {
      const response = await run();

      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    });
  });

  describe('auth cookie 속성(AU-R89·AU-R90)', () => {
    it('로그인 성공의 access·renewal cookie는 HttpOnly·SameSite=Lax·Path=/이고 Domain이 없다', async () => {
      stubJsonFetch({
        success: true,
        accessToken: ACCESS_TOKEN,
        renewalToken: RENEWAL_TOKEN,
        rememberMe: true,
        user: SESSION_USER,
      });

      const response = await postLogin(
        post('/api/auth/login', {
          body: { email: 'student@kangwon.ac.kr', password: 'pass1234', rememberMe: true },
        }),
      );

      for (const name of ['auth-token', 'auth-renewal-token']) {
        const attributes = cookieAttributes(setCookie(response, name));
        expect(attributes, name).toEqual(
          expect.arrayContaining(['httponly', 'samesite=lax', 'path=/']),
        );
        expect(
          attributes.some((attribute) => attribute.startsWith('domain=')),
          name,
        ).toBe(false);
      }
    });
  });

  it('renewal cookie만 남은 로그아웃은 renewal token을 폐기 후보로 넘기고 cookie를 지운다(AU-R80·AU-R106)', async () => {
    const fetchMock = stubJsonFetch({ success: true });

    const response = await postLogout(
      post('/api/auth/logout', { cookie: `auth-renewal-token=${RENEWAL_TOKEN}` }),
    );

    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/auth/logout');
    const init = firstFetchInit(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({ renewalToken: RENEWAL_TOKEN });
    expect(new Headers(init.headers).has('authorization'), 'upstream Authorization').toBe(false);
    expect(response.cookies.get('auth-token')).toMatchObject({ value: '', maxAge: 0 });
    expect(response.cookies.get('auth-renewal-token')).toMatchObject({ value: '', maxAge: 0 });
  });

  it('재설정 성공은 재설정 grant와 auth cookie를 모두 지우고 upstream이 token을 보내도 새 token을 싣지 않는다(AU-R66·AU-R80)', async () => {
    const fetchMock = stubJsonFetch({
      success: true,
      accessToken: NEXT_ACCESS_TOKEN,
      renewalToken: NEXT_RENEWAL_TOKEN,
      rememberMe: true,
    });

    const response = await postResetPassword(
      post('/api/auth/reset-password', {
        body: { newPassword: 'NewPass1234' },
        cookie: `password-reset-grant=${RESET_GRANT}; auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`,
      }),
    );

    expect(new Headers(firstFetchInit(fetchMock).headers).get('x-auth-verification-grant')).toBe(
      RESET_GRANT,
    );
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(response.cookies.get('password-reset-grant')).toMatchObject({ value: '', maxAge: 0 });
    expect(response.cookies.get('auth-token')).toMatchObject({ value: '', maxAge: 0 });
    expect(response.cookies.get('auth-renewal-token')).toMatchObject({ value: '', maxAge: 0 });
    const setCookieLines = response.headers.getSetCookie().join('\n');
    expect(setCookieLines, 'reset Set-Cookie').not.toContain(NEXT_ACCESS_TOKEN);
    expect(setCookieLines, 'reset Set-Cookie').not.toContain(NEXT_RENEWAL_TOKEN);
  });

  describe('session 확인 중 API 장애는 unavailable이고 cookie를 그대로 둔다(AU-R26·AU-R54·AU-R79)', () => {
    const cookie = `auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`;

    it('upstream 5xx', async () => {
      stubJsonFetch({ success: false, code: 'INTERNAL_SERVER_ERROR' }, 500);

      const response = await resolveSession(post('/api/auth/session/resolve', { cookie }));

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        status: 'unavailable',
        code: 'AUTH_SESSION_UNAVAILABLE',
      });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.headers.get('cache-control')).toBe('no-store');
    });

    it('upstream 지연이 timeout을 넘음', async () => {
      vi.useFakeTimers();
      stubPendingFetch();

      const pending = resolveSession(post('/api/auth/session/resolve', { cookie }));
      await vi.advanceTimersByTimeAsync(8_000);
      const response = await pending;

      expect(response.status).toBe(504);
      await expect(response.json()).resolves.toEqual({
        status: 'unavailable',
        code: 'AUTH_SESSION_UNAVAILABLE',
      });
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.headers.get('cache-control')).toBe('no-store');
    });
  });
});
