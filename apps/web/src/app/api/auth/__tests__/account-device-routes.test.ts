import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { GET as listSessions } from '../sessions/route';
import { DELETE as revokeSession } from '../sessions/[sessionId]/route';
import { POST as revokeOtherSessions } from '../sessions/revoke-others/route';

// Phase B6 device BFF: the device list and ending another device forward the signed-in member's access token to the
// API session routes, answer no-store, and pass only the contract body or the safe error fields.

const ACCESS_TOKEN = `v1.device-access.${'a'.repeat(43)}`;
const OTHER_SESSION_ID = '0f6b6f0e-4a8f-4a52-9c3e-6f1d2b7c8a90';

const DEVICE_LIST = {
  sessions: [
    {
      id: '6d2b1c0a-1111-4c3d-8e9f-0a1b2c3d4e5f',
      clientKind: 'WEB',
      deviceName: 'Chrome · macOS',
      createdAt: '2026-12-01T00:00:00.000Z',
      lastUsedAt: '2026-12-08T09:00:00.000Z',
      current: true,
    },
    {
      id: OTHER_SESSION_ID,
      clientKind: 'MOBILE',
      deviceName: '알 수 없는 기기',
      createdAt: '2026-12-02T00:00:00.000Z',
      lastUsedAt: '2026-12-07T09:00:00.000Z',
      current: false,
    },
  ],
};

function deviceRequest(
  path: string,
  method: 'GET' | 'DELETE',
  cookie = `auth-token=${ACCESS_TOKEN}`,
) {
  return createBffRequest(path, {
    method,
    headers: { Cookie: cookie, 'user-agent': 'vitest' },
  });
}

function revokeContext(sessionId: string) {
  return { params: Promise.resolve({ sessionId }) };
}

// Ending every other device posts with no body: the API knows the requesting session from the access token.
function revokeOthersRequest() {
  return createBffRequest('/api/auth/sessions/revoke-others', {
    method: 'POST',
    headers: { Cookie: `auth-token=${ACCESS_TOKEN}`, 'user-agent': 'vitest' },
  });
}

describe('auth device BFF routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('기기 목록은 access cookie를 Bearer로 GET /auth/sessions에 넘기고 목록 contract 그대로 no-store로 답한다', async () => {
    const fetchMock = stubJsonFetch(DEVICE_LIST);

    const response = await listSessions(deviceRequest('/api/auth/sessions', 'GET'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/auth/sessions');
    const init = firstFetchInit(fetchMock);
    expect(init).toEqual(expect.objectContaining({ method: 'GET', cache: 'no-store' }));
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new Headers(init.headers).get('cookie')).toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual(DEVICE_LIST);
  });

  it('기기 목록 성공 응답이 목록 contract와 다르면 그 body를 넘기지 않고 502로 답한다', async () => {
    stubJsonFetch({ sessions: [{ id: OTHER_SESSION_ID, userAgent: 'raw agent' }] });

    const response = await listSessions(deviceRequest('/api/auth/sessions', 'GET'));

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
  });

  it('기기 목록 거절(재동의 필요 403)은 안전한 오류 field만 같은 status로 넘긴다', async () => {
    stubJsonFetch(
      {
        success: false,
        statusCode: 403,
        code: 'AUTH_RECONSENT_REQUIRED',
        error: '바뀐 약관에 다시 동의해 주세요.',
        path: '/auth/sessions',
      },
      403,
    );

    const response = await listSessions(deviceRequest('/api/auth/sessions', 'GET'));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_RECONSENT_REQUIRED',
      error: '바뀐 약관에 다시 동의해 주세요.',
    });
  });

  it('기기 목록 upstream 5xx는 서비스 불가 503으로 답한다', async () => {
    stubJsonFetch({ success: false, code: 'INTERNAL' }, 500);

    const response = await listSessions(deviceRequest('/api/auth/sessions', 'GET'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_UNAVAILABLE',
    });
  });

  it('다른 기기 종료는 그 session id로 DELETE /auth/sessions/:id를 Bearer와 함께 부르고 결과를 no-store로 넘긴다', async () => {
    const fetchMock = stubJsonFetch({ success: true });

    const response = await revokeSession(
      deviceRequest(`/api/auth/sessions/${OTHER_SESSION_ID}`, 'DELETE'),
      revokeContext(OTHER_SESSION_ID),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstFetchInput(fetchMock)).toBe(
      `http://localhost:4000/auth/sessions/${OTHER_SESSION_ID}`,
    );
    const init = firstFetchInit(fetchMock);
    expect(init).toEqual(expect.objectContaining({ method: 'DELETE', cache: 'no-store' }));
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ success: true });
  });

  it.each(['..', 'not-a-session', '..%2Flogout', `${OTHER_SESSION_ID}/extra`])(
    '다른 기기 종료는 session id가 아닌 경로 값(%s)을 upstream에 넘기지 않고 400으로 답한다',
    async (sessionId) => {
      const fetchMock = stubJsonFetch({ success: true });

      const response = await revokeSession(
        deviceRequest('/api/auth/sessions/x', 'DELETE'),
        revokeContext(sessionId),
      );

      expect(fetchMock).not.toHaveBeenCalled();
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'AUTH_SESSION_ID_INVALID',
        userActionable: false,
      });
    },
  );

  it('다른 기기 종료 거절(현재 기기 409)은 안전한 오류 field만 같은 status로 넘긴다', async () => {
    stubJsonFetch(
      {
        success: false,
        statusCode: 409,
        code: 'AUTH_SESSION_IS_CURRENT',
        error: '지금 쓰는 기기는 로그아웃으로 끝내 주세요.',
        path: `/auth/sessions/${OTHER_SESSION_ID}`,
      },
      409,
    );

    const response = await revokeSession(
      deviceRequest(`/api/auth/sessions/${OTHER_SESSION_ID}`, 'DELETE'),
      revokeContext(OTHER_SESSION_ID),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_SESSION_IS_CURRENT',
      error: '지금 쓰는 기기는 로그아웃으로 끝내 주세요.',
    });
  });

  it.each([2, 0])(
    '다른 기기 모두 로그아웃은 POST /auth/sessions/revoke-others를 Bearer와 body 없이 부르고 끝낸 수(%i)를 no-store로 넘긴다',
    async (revokedCount) => {
      const fetchMock = stubJsonFetch({ success: true, revokedCount });

      const response = await revokeOtherSessions(revokeOthersRequest());

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/auth/sessions/revoke-others');
      const init = firstFetchInit(fetchMock);
      expect(init).toEqual(expect.objectContaining({ method: 'POST', cache: 'no-store' }));
      expect(init.body).toBeUndefined();
      expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({ success: true, revokedCount });
    },
  );

  it('다른 기기 모두 로그아웃 성공 응답이 계약과 다르면 그 body를 넘기지 않고 502로 답한다', async () => {
    stubJsonFetch({ success: true, revokedCount: 1, sessionIds: [OTHER_SESSION_ID] });

    const response = await revokeOtherSessions(revokeOthersRequest());

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
  });

  it.each([
    [401, 'UNAUTHENTICATED', '로그인이 필요합니다.'],
    [403, 'AUTH_RECONSENT_REQUIRED', '약관 재동의가 필요합니다.'],
    [403, 'INSUFFICIENT_CAPABILITY', '요청을 수행할 권한이 없습니다.'],
  ])(
    '다른 기기 모두 로그아웃 거절 %i(%s)은 안전한 오류 field만 같은 status로 넘긴다',
    async (status, code, error) => {
      stubJsonFetch(
        {
          success: false,
          statusCode: status,
          code,
          error,
          path: '/auth/sessions/revoke-others',
          requiredCapabilities: ['auth.session.revoke.self'],
        },
        status,
      );

      const response = await revokeOtherSessions(revokeOthersRequest());

      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({ success: false, code, error });
    },
  );

  it('다른 기기 모두 로그아웃 요청 제한 429는 같은 status와 Retry-After로 재시도 대기와 안전한 field만 넘긴다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
            code: 'TOO_MANY_REQUESTS',
            statusCode: 429,
            timestamp: '2026-12-15T00:00:00.000Z',
            path: '/auth/sessions/revoke-others',
            retryAfterSeconds: 31,
          }),
          {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '31' },
          },
        );
      }),
    );

    const response = await revokeOtherSessions(revokeOthersRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Retry-After')).toBe('31');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
      retryAfterSeconds: 31,
    });
  });

  it('다른 기기 모두 로그아웃 upstream 5xx는 서비스 불가 503으로 답한다', async () => {
    stubJsonFetch({ success: false, error: 'internal', stack: 'secret' }, 500);

    const response = await revokeOtherSessions(revokeOthersRequest());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_UNAVAILABLE',
    });
  });
});
