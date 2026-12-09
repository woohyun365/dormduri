import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as deleteAccount } from '../delete-account/route';

// Phase B6 account deletion BFF (D-AST6 BR-Q7): only the re-entered password goes to `POST /api/users/me/delete`
// with the member's access token, and the auth cookies are cleared only when the API accepts the deletion.

const ACCESS_TOKEN = `v1.delete-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.delete-renewal.${'b'.repeat(43)}`;
const ACCEPTED = { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-09T00:00:00.000Z' };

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

function deletionRequest(body: unknown) {
  return new NextRequest('http://localhost/api/auth/delete-account', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`,
      'user-agent': 'vitest',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function expectAuthCookiesCleared(
  response: Response & { cookies: { get(name: string): unknown } },
) {
  for (const name of ['auth-token', 'auth-renewal-token']) {
    expect(response.cookies.get(name)).toEqual(
      expect.objectContaining({ value: '', maxAge: 0, httpOnly: true, sameSite: 'lax', path: '/' }),
    );
  }
}

describe('account deletion BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('비밀번호만 Bearer와 함께 POST /api/users/me/delete로 넘기고 받아들인 결과에 auth cookie를 지운다', async () => {
    const fetchMock = stubFetch(ACCEPTED, 201);

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0]!;
    expect(String(input)).toBe('http://localhost:4000/api/users/me/delete');
    expect(init).toEqual(expect.objectContaining({ method: 'POST', cache: 'no-store' }));
    expect(JSON.parse(String(init?.body))).toEqual({ password: 'pass1234' });
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new Headers(init?.headers).get('cookie')).toBeNull();
    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual(ACCEPTED);
    expectAuthCookiesCleared(response);
  });

  it.each([
    ['다른 field가 섞인 body', { password: 'pass1234', userId: 'someone-else' }],
    ['비밀번호가 빈 body', { password: '' }],
    ['비밀번호가 없는 body', {}],
    ['JSON이 아닌 body', 'password=pass1234'],
  ])('%s는 upstream에 넘기지 않고 400으로 답하며 cookie를 지우지 않는다', async (_label, body) => {
    const fetchMock = stubFetch(ACCEPTED, 201);

    const response = await deleteAccount(deletionRequest(body));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'INVALID_ACCOUNT_DELETION_REQUEST',
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')).toBeUndefined();
  });

  it('비밀번호 불일치 거절은 그대로 넘기고 cookie를 지우지 않는다', async () => {
    stubFetch(
      {
        success: false,
        statusCode: 400,
        code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH',
        error: '비밀번호가 일치하지 않습니다.',
      },
      400,
    );

    const response = await deleteAccount(deletionRequest({ password: 'wrong-pass' }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH',
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')).toBeUndefined();
  });

  it('받아들인 응답이 탈퇴 contract와 다르면 502로 답하고 cookie를 지우지 않는다', async () => {
    stubFetch({ state: 'DELETED', deletedAt: ACCEPTED.deletedAt, retentionEndsAt: 'later' }, 201);

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_INVALID',
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });

  it('upstream이 응답하지 않으면 cookie를 지우지 않고 서비스 불가로 답한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(response.status).toBeGreaterThanOrEqual(500);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'BFF_UPSTREAM_UNAVAILABLE',
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });
});
