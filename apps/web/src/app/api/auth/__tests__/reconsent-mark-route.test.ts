import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserSessionResolutionSchema } from '@repo/account-contract';
import { POST as postLogin } from '../login/route';
import { POST as resolveSession } from '../session/resolve/route';

// Phase B6 (PR-2 input): the login and session BFF carry the API's reconsent mark to the browser result only while
// the member owes reconsent, so the screen can send them to the reconsent screen. Otherwise the field is absent.

const ACCESS_TOKEN = `v1.reconsent-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.reconsent-renewal.${'b'.repeat(43)}`;
const RENEWED_ACCESS_TOKEN = `v1.reconsent-renewed-access.${'c'.repeat(43)}`;
const NEXT_RENEWAL_TOKEN = `v1.reconsent-next-renewal.${'d'.repeat(43)}`;

const SESSION_USER = {
  id: 'user-1',
  email: 'test@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'M',
  campus: 'CHUNCHEON',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function loginRequest() {
  return new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'user-agent': 'vitest' },
    body: JSON.stringify({
      email: 'student@kangwon.ac.kr',
      password: 'pass1234',
      rememberMe: false,
    }),
  });
}

function sessionRequest(cookie: string) {
  return new NextRequest('http://localhost/api/auth/session/resolve', {
    method: 'POST',
    headers: { Cookie: cookie, 'user-agent': 'vitest' },
  });
}

function loginSuccess(extra: Record<string, unknown> = {}) {
  return {
    success: true,
    accessToken: ACCESS_TOKEN,
    renewalToken: RENEWAL_TOKEN,
    rememberMe: false,
    ...extra,
  };
}

describe('auth BFF reconsent mark', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('login BFF는 재동의 대기 로그인 성공의 reconsentRequired: true를 browser body로 넘기고 token은 cookie로만 둔다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(loginSuccess({ reconsentRequired: true }))),
    );

    const response = await postLogin(loginRequest());

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ success: true, reconsentRequired: true });
    expect(response.cookies.get('auth-token')?.value).toBe(ACCESS_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(RENEWAL_TOKEN);
  });

  it('login BFF는 대기가 아닌 로그인 성공에 reconsentRequired를 싣지 않는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(loginSuccess())),
    );

    const response = await postLogin(loginRequest());

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ success: true });
    expect(body).not.toHaveProperty('reconsentRequired');
  });

  it('login BFF는 표시가 true가 아닌 upstream 응답을 표시로 넘기지 않고 서비스 불가로 답한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(loginSuccess({ reconsentRequired: false }))),
    );

    const response = await postLogin(loginRequest());

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ success: false, code: 'AUTH_SERVICE_UNAVAILABLE' });
    expect(body).not.toHaveProperty('reconsentRequired');
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });

  it('session BFF는 access session 응답의 재동의 표시를 browser 결과로 넘긴다', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ authenticated: true, user: SESSION_USER, reconsentRequired: true }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await resolveSession(sessionRequest(`auth-token=${ACCESS_TOKEN}`));

    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toEqual({ status: 'authenticated', user: SESSION_USER, reconsentRequired: true });
    expect(browserSessionResolutionSchema.parse(body)).toEqual(body);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('session BFF는 대기가 아닌 access session 응답에 표시를 싣지 않는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ authenticated: true, user: SESSION_USER })),
    );

    const response = await resolveSession(sessionRequest(`auth-token=${ACCESS_TOKEN}`));

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: 'authenticated', user: SESSION_USER });
    expect(body).not.toHaveProperty('reconsentRequired');
  });

  it('session BFF는 renewal로 다시 읽은 session 응답의 재동의 표시도 넘기고 새 cookie를 둔다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ authenticated: false, reason: 'ACCESS_EXPIRED' }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          accessToken: RENEWED_ACCESS_TOKEN,
          renewalToken: NEXT_RENEWAL_TOKEN,
          rememberMe: false,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ authenticated: true, user: SESSION_USER, reconsentRequired: true }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const response = await resolveSession(
      sessionRequest(`auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`),
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    await expect(response.json()).resolves.toEqual({
      status: 'authenticated',
      user: SESSION_USER,
      reconsentRequired: true,
    });
    expect(response.cookies.get('auth-token')?.value).toBe(RENEWED_ACCESS_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(NEXT_RENEWAL_TOKEN);
  });

  it('session BFF는 renewal로 다시 읽은 대기 아닌 session 응답에 표시를 싣지 않는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ authenticated: false, reason: 'ACCESS_EXPIRED' }))
        .mockResolvedValueOnce(
          jsonResponse({
            success: true,
            accessToken: RENEWED_ACCESS_TOKEN,
            renewalToken: NEXT_RENEWAL_TOKEN,
            rememberMe: false,
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ authenticated: true, user: SESSION_USER })),
    );

    const response = await resolveSession(
      sessionRequest(`auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`),
    );

    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: 'authenticated', user: SESSION_USER });
    expect(body).not.toHaveProperty('reconsentRequired');
  });
});
