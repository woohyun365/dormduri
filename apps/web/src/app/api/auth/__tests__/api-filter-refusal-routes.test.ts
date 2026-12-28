import { NextRequest, type NextResponse } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE } from '@repo/account-contract';
import { POST as changePasswordWithEmailCode } from '../change-password/email-code/route';
import { POST as changePassword } from '../change-password/route';
import { POST as login } from '../login/route';
import { POST as renewSession } from '../renew-session/route';
import { POST as resolveSession } from '../session/resolve/route';
import { POST as signup } from '../signup/route';
import { POST as verifyChangePasswordCode } from '../verify-change-password-code/route';
import { POST as verifyEmailCode } from '../verify-email-code/route';
import { POST as verifyResetCode } from '../verify-reset-code/route';

// Every auth route that checks the API's answer against its contract, given each refusal the API answers through its
// error filter (apps/api/src/platform/http/api-exception.filter.ts): the refusal's own fields with statusCode, timestamp
// and path added, and the wait of a 429 or 503 as retryAfterSeconds and the Retry-After header. The guard refusals
// (401·403) and request limits (429) reach the screen with their status, code, error and wait; the password hash delay
// (503) keeps its wait; a refusal the contract does not describe still answers 502.

const ACCESS_TOKEN = `v1.filter-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.filter-renewal.${'r'.repeat(43)}`;
const CHANGE_GRANT = `v1.change-password.${'g'.repeat(43)}`;
const SIGNUP_GRANT = `v1.signup-code.${'s'.repeat(43)}`;

const SIGNUP_BODY = {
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

function post(path: string, body: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'user-agent': 'vitest',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

type AuthRoute = {
  apiPath: string;
  send: () => Promise<NextResponse>;
};

const ROUTES: Record<string, AuthRoute> = {
  'change-password': {
    apiPath: '/auth/change-password',
    send: () =>
      changePassword(
        post(
          '/api/auth/change-password',
          { currentPassword: 'OldPass1234', newPassword: 'NewPass1234' },
          `auth-token=${ACCESS_TOKEN}`,
        ),
      ),
  },
  'change-password/email-code': {
    apiPath: '/auth/change-password/email-code',
    send: () =>
      changePasswordWithEmailCode(
        post(
          '/api/auth/change-password/email-code',
          { newPassword: 'NewPass1234' },
          `auth-token=${ACCESS_TOKEN}; change-password-grant=${CHANGE_GRANT}`,
        ),
      ),
  },
  'verify-change-password-code': {
    apiPath: '/auth/verify-change-password-code',
    send: () =>
      verifyChangePasswordCode(
        post(
          '/api/auth/verify-change-password-code',
          { code: '123456' },
          `auth-token=${ACCESS_TOKEN}`,
        ),
      ),
  },
  login: {
    apiPath: '/auth/login',
    send: () =>
      login(
        post('/api/auth/login', {
          email: 'student@kangwon.ac.kr',
          password: 'pass1234',
          rememberMe: false,
        }),
      ),
  },
  signup: {
    apiPath: '/auth/signup',
    send: () =>
      signup(post('/api/auth/signup', SIGNUP_BODY, `signup-verification-grant=${SIGNUP_GRANT}`)),
  },
  'verify-email-code': {
    apiPath: '/auth/verify-email-code',
    send: () =>
      verifyEmailCode(
        post('/api/auth/verify-email-code', { email: 'student@kangwon.ac.kr', code: '123456' }),
      ),
  },
  'verify-reset-code': {
    apiPath: '/auth/verify-reset-code',
    send: () =>
      verifyResetCode(
        post('/api/auth/verify-reset-code', { email: 'student@kangwon.ac.kr', code: '123456' }),
      ),
  },
  'renew-session': {
    apiPath: '/auth/renew-session',
    send: () =>
      renewSession(post('/api/auth/renew-session', {}, `auth-renewal-token=${RENEWAL_TOKEN}`)),
  },
};

type Refusal = {
  status: number;
  code: string;
  error: string;
  extras?: Record<string, unknown>;
  wait?: number;
};

const UNAUTHENTICATED: Refusal = {
  status: 401,
  code: 'UNAUTHENTICATED',
  error: '로그인이 필요합니다.',
};
const RECONSENT_REQUIRED: Refusal = {
  status: 403,
  code: 'AUTH_RECONSENT_REQUIRED',
  error: '약관 재동의가 필요합니다.',
};
const INSUFFICIENT_CAPABILITY: Refusal = {
  status: 403,
  code: 'INSUFFICIENT_CAPABILITY',
  error: '요청을 수행할 권한이 없습니다.',
  extras: { requiredCapabilities: ['auth.password.change.self'] },
};
// The request limit of the API throttler guards, on every route: by account for a signed-in member, whose requests also
// have an address limit, and by address without a session and on a public route (AU-R165).
const IP_LIMIT: Refusal = {
  status: 429,
  code: 'TOO_MANY_REQUESTS',
  error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
  wait: 30,
};
const CHANGE_PASSWORD_THROTTLED: Refusal = {
  status: 429,
  code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
  error: '비밀번호 변경이 잠시 제한됐어요.',
  wait: 42,
};
const SIGNUP_SUBMISSION_THROTTLED: Refusal = {
  status: 429,
  code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
  error: '가입 요청이 잠시 제한됐어요.',
  wait: 420,
};

// The refusals each route's API endpoint answers through the error filter and the screen reads, by route.
const PASSED_REFUSALS: Array<[string, Refusal]> = [
  ['change-password', UNAUTHENTICATED],
  ['change-password', RECONSENT_REQUIRED],
  ['change-password', INSUFFICIENT_CAPABILITY],
  ['change-password', CHANGE_PASSWORD_THROTTLED],
  ['change-password', IP_LIMIT],
  ['change-password/email-code', UNAUTHENTICATED],
  ['change-password/email-code', RECONSENT_REQUIRED],
  ['change-password/email-code', INSUFFICIENT_CAPABILITY],
  ['change-password/email-code', CHANGE_PASSWORD_THROTTLED],
  ['change-password/email-code', IP_LIMIT],
  ['verify-change-password-code', UNAUTHENTICATED],
  ['verify-change-password-code', RECONSENT_REQUIRED],
  ['verify-change-password-code', INSUFFICIENT_CAPABILITY],
  ['verify-change-password-code', IP_LIMIT],
  ['login', IP_LIMIT],
  ['signup', SIGNUP_SUBMISSION_THROTTLED],
  ['signup', IP_LIMIT],
  ['verify-email-code', IP_LIMIT],
  ['verify-reset-code', IP_LIMIT],
  ['renew-session', IP_LIMIT],
];

function stubApiFilterRefusal(apiPath: string, refusal: Refusal) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: false,
          error: refusal.error,
          code: refusal.code,
          statusCode: refusal.status,
          timestamp: '2026-12-15T08:00:00.000Z',
          path: apiPath,
          ...refusal.extras,
          ...(refusal.wait !== undefined ? { retryAfterSeconds: refusal.wait } : {}),
        }),
        {
          status: refusal.status,
          headers: {
            'Content-Type': 'application/json',
            ...(refusal.wait !== undefined ? { 'Retry-After': String(refusal.wait) } : {}),
          },
        },
      );
    }),
  );
}

describe('auth BFF routes with the API error filter refusals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(
    PASSED_REFUSALS.map(
      ([name, refusal]) => [name, `${refusal.status} ${refusal.code}`, refusal] as const,
    ),
  )('%s passes %s with its status, code, error and wait', async (routeName, _label, refusal) => {
    const route = ROUTES[routeName]!;
    stubApiFilterRefusal(route.apiPath, refusal);

    const response = await route.send();

    expect(response.status).toBe(refusal.status);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Retry-After')).toBe(
      refusal.wait !== undefined ? String(refusal.wait) : null,
    );
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: refusal.error,
      code: refusal.code,
      ...(refusal.wait !== undefined ? { retryAfterSeconds: refusal.wait } : {}),
    });
    // A refusal settles nothing about the login or a grant (AU-R26), so no cookie is set or cleared.
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  // The session check reads the IP limit on the session or renewal answer as unavailable, and keeps the cookies.
  it.each([
    ['/auth/session', `auth-token=${ACCESS_TOKEN}`],
    ['/auth/renew-session', `auth-renewal-token=${RENEWAL_TOKEN}`],
  ])(
    'the session check answers unavailable for the IP limit on %s and keeps the cookies',
    async (apiPath, cookie) => {
      stubApiFilterRefusal(apiPath, IP_LIMIT);

      const response = await resolveSession(post('/api/auth/session/resolve', {}, cookie));

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        status: 'unavailable',
        code: 'AUTH_SESSION_UNAVAILABLE',
      });
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );

  it.each([
    ['/auth/session', `auth-token=${ACCESS_TOKEN}`],
    ['/auth/renew-session', `auth-renewal-token=${RENEWAL_TOKEN}`],
  ])('the session check says how long the IP limit on %s lasts', async (apiPath, cookie) => {
    stubApiFilterRefusal(apiPath, IP_LIMIT);

    const response = await resolveSession(post('/api/auth/session/resolve', {}, cookie));

    expect(response.headers.get('retry-after')).toBe(String(IP_LIMIT.wait));
  });

  it.each(['change-password', 'change-password/email-code', 'login', 'signup'])(
    '%s keeps the wait of the password hash delay',
    async (routeName) => {
      const route = ROUTES[routeName]!;
      stubApiFilterRefusal(route.apiPath, {
        status: 503,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        error: '비밀번호 처리가 잠시 지연되고 있어요.',
        wait: 2,
      });

      const response = await route.send();

      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('2');
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        userActionable: false,
        retryAfterSeconds: 2,
      });
    },
  );

  // The API's request validation answer has formErrors, details and fieldErrors lists, which no auth contract
  // describes; the BFF checks the request first, so this answer means the two disagree.
  it.each(Object.keys(ROUTES))(
    '%s still answers 502 for a request validation refusal the contract does not describe',
    async (routeName) => {
      const route = ROUTES[routeName]!;
      stubApiFilterRefusal(route.apiPath, {
        status: 400,
        code: 'INVALID_REQUEST_BODY',
        error: '요청 본문이 올바르지 않습니다.',
        extras: {
          formErrors: [],
          fieldErrors: { code: ['인증 코드는 6자리 숫자여야 합니다.'] },
          details: [
            { path: 'code', message: '인증 코드는 6자리 숫자여야 합니다.', code: 'custom' },
          ],
        },
      });

      const response = await route.send();

      expect(response.status).toBe(502);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).not.toHaveProperty('statusCode');
      expect(body).not.toHaveProperty('path');
      expect(body).not.toHaveProperty('details');
    },
  );
});

// The renewal route clears the login cookies only when the service answers that this renewal is over (AU-R25); an
// answer that settles nothing, such as an unreachable service, keeps them (AU-R26).
describe('auth renewal route cookies', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function renew() {
    return renewSession(post('/api/auth/renew-session', {}, `auth-renewal-token=${RENEWAL_TOKEN}`));
  }

  it.each(['AUTH_SESSION_RENEWAL_REQUIRED', 'AUTH_SESSION_RENEWAL_REUSED'])(
    'clears the login cookies when the service answers %s',
    async (code) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ success: false, code, error: '다시 로그인해 주세요.' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
        ),
      );

      const response = await renew();

      await expect(response.json()).resolves.toMatchObject({ success: false, code });
      expect(response.cookies.get('auth-token')).toMatchObject({ value: '', maxAge: 0 });
      expect(response.cookies.get('auth-renewal-token')).toMatchObject({ value: '', maxAge: 0 });
    },
  );

  it('keeps the login cookies when the service cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    const response = await renew();

    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
