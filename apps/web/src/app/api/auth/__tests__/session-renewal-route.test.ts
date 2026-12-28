import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_CALL_LIMIT_MS } from '@/auth/api/request-json';
import { BFF_DEFAULT_TIMEOUT_MS } from '../../_bff/forward';
import { POST as resolveSession } from '../session/resolve/route';
import { POST as renewSession } from '../renew-session/route';

const EXPIRED_ACCESS_TOKEN = `v1.session-expired-access.${'e'.repeat(43)}`;
const CURRENT_RENEWAL_TOKEN = `v1.session-current-renewal.${'f'.repeat(43)}`;
const RENEWED_ACCESS_TOKEN = `v1.session-renewed-access.${'a'.repeat(43)}`;
const NEXT_RENEWAL_TOKEN = `v1.session-next-renewal.${'b'.repeat(43)}`;

describe('auth BFF session renewal transport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rememberMe=false session도 access 만료 후 renewal cookie로 복구한다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ authenticated: false, reason: 'ACCESS_EXPIRED' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            accessToken: RENEWED_ACCESS_TOKEN,
            renewalToken: NEXT_RENEWAL_TOKEN,
            rememberMe: false,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            authenticated: true,
            user: {
              id: 'user-1',
              email: 'test@kangwon.ac.kr',
              nickname: '테스터',
              gender: 'M',
              campus: 'CHUNCHEON',
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const request = new NextRequest('http://localhost/api/auth/session/resolve', {
      method: 'POST',
      headers: {
        Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}; auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
        'x-forwarded-for': '2001:0DB8:0:0:0:0:0:1',
        'user-agent': 'vitest',
      },
    });

    const response = await resolveSession(request);

    await expect(response.json()).resolves.toMatchObject({
      status: 'authenticated',
      user: { id: 'user-1', email: 'test@kangwon.ac.kr' },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:4000/auth/renew-session',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ renewalToken: CURRENT_RENEWAL_TOKEN }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'http://localhost:4000/auth/session',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${RENEWED_ACCESS_TOKEN}` }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(new Headers(init.headers).get('x-forwarded-for')).toBe('2001:db8::1');
    }
    expect(response.cookies.get('auth-token')?.value).toBe(RENEWED_ACCESS_TOKEN);
    expect(response.cookies.get('auth-token')?.maxAge).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(NEXT_RENEWAL_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.maxAge).toBeUndefined();
  });

  it('renew-session route는 renewalToken/accessToken을 응답 body로 노출하지 않고 cookie만 rotate한다', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          accessToken: RENEWED_ACCESS_TOKEN,
          renewalToken: NEXT_RENEWAL_TOKEN,
          rememberMe: true,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const request = new NextRequest('http://localhost/api/auth/renew-session', {
      method: 'POST',
      headers: {
        Cookie: `auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
        'x-forwarded-for': '203.0.113.10',
      },
    });

    const response = await renewSession(request);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/auth/renew-session',
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-forwarded-for': '203.0.113.10' }),
      }),
    );
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(response.cookies.get('auth-token')?.value).toBe(RENEWED_ACCESS_TOKEN);
    expect(response.cookies.get('auth-token')?.maxAge).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(NEXT_RENEWAL_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.maxAge).toBe(60 * 60 * 24 * 7);
  });

  it('rememberMe=false renewal은 access와 renewal cookie를 browser-session으로 유지한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            accessToken: RENEWED_ACCESS_TOKEN,
            renewalToken: NEXT_RENEWAL_TOKEN,
            rememberMe: false,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    const request = new NextRequest('http://localhost/api/auth/renew-session', {
      method: 'POST',
      headers: {
        Cookie: `auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
      },
    });

    const response = await renewSession(request);

    await expect(response.json()).resolves.toEqual({ success: true });
    expect(response.cookies.get('auth-token')?.maxAge).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(NEXT_RENEWAL_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.maxAge).toBeUndefined();
  });

  it('stale renewal은 cookie를 지우지 않고 browser retry budget을 전달한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AUTH_SESSION_RENEWAL_STALE',
            error: '다른 요청에서 로그인 상태를 갱신하고 있습니다.',
            retryAfterMilliseconds: 50,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    const response = await renewSession(
      new NextRequest('http://localhost/api/auth/renew-session', {
        method: 'POST',
        headers: {
          Cookie: `auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
        },
      }),
    );

    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_STALE',
      error: '다른 요청에서 로그인 상태를 갱신하고 있습니다.',
      retryAfterMilliseconds: 50,
    });
    expect(response.headers.get('x-auth-session-retry-after-milliseconds')).toBe('50');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('session resolve의 stale renewal은 unavailable과 retry header를 반환하고 cookie를 보존한다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ authenticated: false, reason: 'ACCESS_EXPIRED' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            code: 'AUTH_SESSION_RENEWAL_STALE',
            error: '다른 요청에서 로그인 상태를 갱신하고 있습니다.',
            retryAfterMilliseconds: 50,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const response = await resolveSession(
      new NextRequest('http://localhost/api/auth/session/resolve', {
        method: 'POST',
        headers: {
          Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}; auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
        },
      }),
    );

    await expect(response.json()).resolves.toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
    expect(response.headers.get('x-auth-session-retry-after-milliseconds')).toBe('50');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('한 확인의 service 요청들은 한도 하나를 나눠 써서, 마지막 요청이 답하지 않아도 갱신한 cookie가 제때 나간다', async () => {
    vi.useFakeTimers();
    try {
      const answers = [
        { authenticated: false, reason: 'ACCESS_EXPIRED' },
        {
          success: true,
          accessToken: RENEWED_ACCESS_TOKEN,
          renewalToken: NEXT_RENEWAL_TOKEN,
          rememberMe: false,
        },
      ];
      const fetchMock = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            const body = answers.shift();
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
            if (body) {
              setTimeout(() => resolve(Response.json(body)), BFF_DEFAULT_TIMEOUT_MS * 0.4);
            }
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const answered = vi.fn();
      const response = resolveSession(
        new NextRequest('http://localhost/api/auth/session/resolve', {
          method: 'POST',
          headers: {
            Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}; auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
          },
        }),
      );
      void response.then(answered);
      await vi.advanceTimersByTimeAsync(BFF_DEFAULT_TIMEOUT_MS);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(answered).toHaveBeenCalledTimes(1);
      const { cookies } = await response;
      expect(cookies.get('auth-token')?.value).toBe(RENEWED_ACCESS_TOKEN);
      expect(cookies.get('auth-renewal-token')?.value).toBe(NEXT_RENEWAL_TOKEN);
      expect(BROWSER_CALL_LIMIT_MS).toBeGreaterThan(BFF_DEFAULT_TIMEOUT_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it('session upstream 장애는 unauthenticated로 축약하거나 기존 cookie를 지우지 않는다', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('upstream unavailable'));
    vi.stubGlobal('fetch', fetchMock);

    const request = new NextRequest('http://localhost/api/auth/session/resolve', {
      method: 'POST',
      headers: {
        Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}; auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
      },
    });

    const response = await resolveSession(request);

    await expect(response.json()).resolves.toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('authoritative session 거부는 unauthenticated로 반환하고 기존 cookie를 정리한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ authenticated: false, reason: 'ACCOUNT_DELETED' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const response = await resolveSession(
      new NextRequest('http://localhost/api/auth/session/resolve', {
        method: 'POST',
        headers: {
          Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}; auth-renewal-token=${CURRENT_RENEWAL_TOKEN}`,
        },
      }),
    );

    await expect(response.json()).resolves.toEqual({ status: 'unauthenticated' });
    expect(response.cookies.get('auth-token')?.maxAge).toBe(0);
    expect(response.cookies.get('auth-renewal-token')?.maxAge).toBe(0);
  });

  // A request without a login cookie has none to clear, so the answer undoes no login made elsewhere.
  it.each([
    ['session resolve', resolveSession, '/api/auth/session/resolve', { status: 'unauthenticated' }],
    [
      'renew-session',
      renewSession,
      '/api/auth/renew-session',
      { success: false, code: 'AUTH_SESSION_RENEWAL_REQUIRED' },
    ],
  ])(
    '%s는 로그인 cookie가 없는 요청에 cookie를 지우는 답을 보내지 않는다',
    async (_, post, path, body) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const response = await post(new NextRequest(`http://localhost${path}`, { method: 'POST' }));

      await expect(response.json()).resolves.toEqual(body);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('renew-session은 renewal cookie 없이 access cookie만 남은 요청의 cookie를 정리한다', async () => {
    const response = await renewSession(
      new NextRequest('http://localhost/api/auth/renew-session', {
        method: 'POST',
        headers: { Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}` },
      }),
    );

    expect(response.cookies.get('auth-token')?.maxAge).toBe(0);
    expect(response.cookies.get('auth-renewal-token')?.maxAge).toBe(0);
  });

  it('session schema mismatch는 cookie를 정리하지 않고 unavailable로 반환한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const response = await resolveSession(
      new NextRequest('http://localhost/api/auth/session/resolve', {
        method: 'POST',
        headers: {
          Cookie: `auth-token=${EXPIRED_ACCESS_TOKEN}`,
        },
      }),
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  // AU-R164: the browser learns of a suspension or a ban from the session check, before the reconsent mark.
  it.each([
    { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' },
    { status: 'BANNED' },
  ])('session 응답의 제한 %j을 browser 결과로 넘긴다', async (restriction) => {
    const user = {
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
    };
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ authenticated: true, user, restriction }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await resolveSession(
      new NextRequest('http://localhost/api/auth/session/resolve', {
        method: 'POST',
        headers: { Cookie: `auth-token=${RENEWED_ACCESS_TOKEN}`, 'user-agent': 'vitest' },
      }),
    );

    await expect(response.json()).resolves.toEqual({ status: 'authenticated', user, restriction });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
