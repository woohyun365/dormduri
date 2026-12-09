import { afterEach, describe, expect, it, vi } from 'vitest';
import { BFF_DEFAULT_TIMEOUT_MS } from '@/app/api/_bff/forward';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST as recordConsents } from './route';
import { GET as getPendingConsents } from './pending/route';

// Phase B6 reconsent BFF: the pending list and the consent record forward the member's access token to the API
// reconsent routes and answer no-store. The record sends upstream only a JSON body that is the consent request
// contract, and a success body passes only when it is the pending-list contract.

const ACCESS_TOKEN = `v1.reconsent-bff-access.${'a'.repeat(43)}`;

function pendingRequest() {
  return createBffRequest('/api/legal/consents/pending', {
    method: 'GET',
    headers: { Cookie: `auth-token=${ACCESS_TOKEN}`, 'user-agent': 'vitest' },
  });
}

function consentRequest(body: unknown, contentType = 'application/json') {
  return createBffRequest('/api/legal/consents', {
    method: 'POST',
    headers: {
      Cookie: `auth-token=${ACCESS_TOKEN}`,
      'user-agent': 'vitest',
      'Content-Type': contentType,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('reconsent BFF routes', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('재동의 대기는 Bearer와 함께 GET /api/legal/consents/pending을 부르고 대기 목록을 no-store로 넘긴다', async () => {
    const fetchMock = stubJsonFetch({ pending: [] });

    const response = await getPendingConsents(pendingRequest());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/legal/consents/pending');
    const init = firstFetchInit(fetchMock);
    expect(init).toEqual(expect.objectContaining({ method: 'GET', cache: 'no-store' }));
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new Headers(init.headers).get('cookie')).toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ pending: [] });
  });

  it('재동의 대기 성공 응답이 대기 목록 contract와 다르면 502로 답한다', async () => {
    stubJsonFetch({ pending: [{ kind: 'UNKNOWN_KIND' }] });

    const response = await getPendingConsents(pendingRequest());

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_INVALID',
    });
  });

  it.each([
    [401, 'AUTH_TOKEN_INVALID', '다시 로그인해 주세요.'],
    [500, 'INTERNAL_SERVER_ERROR', '잠시 후 다시 시도해 주세요.'],
  ])(
    '재동의 대기 upstream %i 거절은 도메인 오류 JSON을 같은 status와 no-store로 넘긴다',
    async (status, code, error) => {
      const upstreamError = { success: false, statusCode: status, code, error };
      stubJsonFetch(upstreamError, status);

      const response = await getPendingConsents(pendingRequest());

      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual(upstreamError);
    },
  );

  it('재동의 기록은 판 id 목록 body를 다시 직렬화해 Bearer와 함께 POST /api/legal/consents로 넘기고 남은 대기를 넘긴다', async () => {
    const fetchMock = stubJsonFetch({ pending: [] }, 201);

    const response = await recordConsents(
      consentRequest(
        '{ "documentVersionIds": ["terms-2026-12-20", "privacy-2026-12-20"] }',
        'application/json; charset=utf-8',
      ),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/legal/consents');
    const init = firstFetchInit(fetchMock);
    expect(init).toEqual(expect.objectContaining({ method: 'POST', cache: 'no-store' }));
    expect(init.body).toBe('{"documentVersionIds":["terms-2026-12-20","privacy-2026-12-20"]}');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ pending: [] });
  });

  it.each([
    [
      '다른 field가 섞인 body',
      { documentVersionIds: ['terms-2026-12-20'], userId: 'someone-else' },
      'application/json',
    ],
    ['판 id가 빈 body', { documentVersionIds: [] }, 'application/json'],
    ['JSON이 아닌 body', 'documentVersionIds=terms-2026-12-20', 'application/json'],
    [
      'form으로 보낸 body',
      'documentVersionIds=terms-2026-12-20',
      'application/x-www-form-urlencoded',
    ],
    [
      '다른 출처가 preflight 없이 보낼 수 있는 text/plain JSON body',
      { documentVersionIds: ['terms-2026-12-20'] },
      'text/plain',
    ],
  ])(
    '재동의 기록은 %s를 upstream에 넘기지 않고 400으로 답한다',
    async (_label, body, contentType) => {
      const fetchMock = stubJsonFetch({ pending: [] }, 201);

      const response = await recordConsents(consentRequest(body, contentType));

      expect(fetchMock).not.toHaveBeenCalled();
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({
        success: false,
        code: 'BFF_REQUEST_BODY_INVALID',
      });
    },
  );

  it('지난 판 동의 거절(409)은 도메인 오류 JSON을 같은 status와 no-store로 넘긴다', async () => {
    const upstreamError = {
      success: false,
      statusCode: 409,
      code: 'LEGAL_CONSENT_STALE',
      error: '다시 확인해 주세요.',
    };
    stubJsonFetch(upstreamError, 409);

    const response = await recordConsents(
      consentRequest({ documentVersionIds: ['terms-2026-01-01'] }),
    );

    expect(response.status).toBe(409);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual(upstreamError);
  });

  it('재동의 기록 upstream이 응답하지 않으면 서비스 불가로 답한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    const response = await recordConsents(
      consentRequest({ documentVersionIds: ['terms-2026-12-20'] }),
    );

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_UNAVAILABLE',
    });
  });

  it('재동의 기록 upstream이 제한 시간 안에 답하지 않으면 504로 답한다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let markFetchStarted: () => void = () => undefined;
    const fetchStarted = new Promise<void>((resolve) => {
      markFetchStarted = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        markFetchStarted();
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      }),
    );

    const pending = recordConsents(consentRequest({ documentVersionIds: ['terms-2026-12-20'] }));
    await fetchStarted;
    await vi.advanceTimersByTimeAsync(BFF_DEFAULT_TIMEOUT_MS);
    const response = await pending;

    expect(response.status).toBe(504);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_TIMEOUT',
    });
  });
});
