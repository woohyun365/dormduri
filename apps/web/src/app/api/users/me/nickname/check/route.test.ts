import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST } from './route';

const AUTH_TOKEN = `v1.session-user.${'a'.repeat(43)}`;

const checkRequest = (body: string) =>
  createBffRequest('/api/users/me/nickname/check', {
    method: 'POST',
    headers: { Cookie: `auth-token=${AUTH_TOKEN}`, 'Content-Type': 'application/json' },
    body,
  });

describe('current-user nickname check BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([{ result: 'AVAILABLE' }, { result: 'REJECTED', reason: 'ALREADY_TAKEN' }])(
    '닉네임 확인을 cookie 인증과 함께 전달하고 답을 돌려준다: %o',
    async (answer) => {
      const fetchMock = stubJsonFetch(answer);

      const response = await POST(checkRequest('{"nickname":"감자두리"}'));

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual(answer);
      expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/users/me/nickname/check');
      expect(firstFetchInit(fetchMock)).toMatchObject({
        method: 'POST',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${AUTH_TOKEN}` },
        body: JSON.stringify({ nickname: '감자두리' }),
      });
    },
  );

  it.each(['{', '{}', '{"nickname":"감자두리","userId":"user-2"}'])(
    '계약과 다른 body(%s)는 upstream 호출 전에 거절한다',
    async (body) => {
      const fetchMock = stubJsonFetch({ result: 'AVAILABLE' });

      const response = await POST(checkRequest(body));

      expect(response.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('요청 한도 거절은 status와 기다릴 시간을 그대로 돌려준다', async () => {
    stubJsonFetch({ success: false, code: 'RATE_LIMITED', retryAfterSeconds: 30 }, 429);

    const response = await POST(checkRequest('{"nickname":"감자두리"}'));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 30,
    });
  });

  it('계약과 다른 성공 응답은 502로 바꾼다', async () => {
    stubJsonFetch({ result: 'MAYBE' });

    const response = await POST(checkRequest('{"nickname":"감자두리"}'));

    expect(response.status).toBe(502);
  });
});
