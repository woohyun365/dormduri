import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as recordConsents } from './route';
import { GET as getPendingConsents } from './pending/route';

// Phase B6 reconsent BFF: the pending list and the consent record forward the member's access token to the API
// reconsent routes, answer no-store, and pass a success body only when it is the pending-list contract.

const ACCESS_TOKEN = `v1.reconsent-bff-access.${'a'.repeat(43)}`;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
    jsonResponse(body, status),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function consentRequest(path: string, init: { method: 'GET' | 'POST'; body?: unknown }) {
  return new NextRequest(`http://localhost${path}`, {
    method: init.method,
    headers: {
      Cookie: `auth-token=${ACCESS_TOKEN}`,
      'user-agent': 'vitest',
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

describe('reconsent BFF routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('재동의 대기는 Bearer와 함께 GET /api/legal/consents/pending을 부르고 대기 목록을 no-store로 넘긴다', async () => {
    const fetchMock = stubFetch({ pending: [] });

    const response = await getPendingConsents(
      consentRequest('/api/legal/consents/pending', { method: 'GET' }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0]!;
    expect(String(input)).toBe('http://localhost:4000/api/legal/consents/pending');
    expect(init).toEqual(expect.objectContaining({ method: 'GET', cache: 'no-store' }));
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new Headers(init?.headers).get('cookie')).toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ pending: [] });
  });

  it('재동의 대기 성공 응답이 대기 목록 contract와 다르면 502로 답한다', async () => {
    stubFetch({ pending: [{ kind: 'UNKNOWN_KIND' }] });

    const response = await getPendingConsents(
      consentRequest('/api/legal/consents/pending', { method: 'GET' }),
    );

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_INVALID',
    });
  });

  it('재동의 기록은 판 id 목록 body를 Bearer와 함께 POST /api/legal/consents로 넘기고 남은 대기를 넘긴다', async () => {
    const fetchMock = stubFetch({ pending: [] }, 201);
    const body = { documentVersionIds: ['terms-2026-12-20', 'privacy-2026-12-20'] };

    const response = await recordConsents(
      consentRequest('/api/legal/consents', { method: 'POST', body }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0]!;
    expect(String(input)).toBe('http://localhost:4000/api/legal/consents');
    expect(init).toEqual(expect.objectContaining({ method: 'POST', cache: 'no-store' }));
    expect(JSON.parse(String(init?.body))).toEqual(body);
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ pending: [] });
  });

  it('지난 판 동의 거절(409)은 그 code를 같은 status로 넘긴다', async () => {
    stubFetch(
      {
        success: false,
        statusCode: 409,
        code: 'LEGAL_CONSENT_STALE',
        error: '다시 확인해 주세요.',
      },
      409,
    );

    const response = await recordConsents(
      consentRequest('/api/legal/consents', {
        method: 'POST',
        body: { documentVersionIds: ['terms-2026-01-01'] },
      }),
    );

    expect(response.status).toBe(409);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'LEGAL_CONSENT_STALE',
    });
  });
});
