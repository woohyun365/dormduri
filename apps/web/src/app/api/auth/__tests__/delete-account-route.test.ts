import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { GET as readDeletionForm, POST as deleteAccount } from '../delete-account/route';

// Phase B6 account deletion BFF (D-AST6 BR-Q7): only the re-entered password, with the reason for leaving when the
// member chose one, goes to `POST /api/users/me/delete` with the member's access token. A refusal passes only the safe error fields, and the auth cookies are cleared
// exactly when the API accepts the deletion.

const ACCESS_TOKEN = `v1.delete-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.delete-renewal.${'b'.repeat(43)}`;
const ACCEPTED = { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-09T00:00:00.000Z' };

function deletionRequest(body: unknown) {
  return createBffRequest('/api/auth/delete-account', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}`,
      'user-agent': 'vitest',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const formRequest = () =>
  createBffRequest('/api/auth/delete-account', {
    headers: { Cookie: `auth-token=${ACCESS_TOKEN}; auth-renewal-token=${RENEWAL_TOKEN}` },
  });

function expectAuthCookiesCleared(
  response: Response & { cookies: { get(name: string): unknown } },
) {
  for (const name of ['auth-token', 'auth-renewal-token']) {
    expect(response.cookies.get(name)).toEqual(
      expect.objectContaining({ value: '', maxAge: 0, httpOnly: true, sameSite: 'lax', path: '/' }),
    );
  }
}

function expectAuthCookiesKept(response: Response & { cookies: { get(name: string): unknown } }) {
  expect(response.cookies.get('auth-token')).toBeUndefined();
  expect(response.cookies.get('auth-renewal-token')).toBeUndefined();
}

describe('account deletion BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('비밀번호만 Bearer와 함께 POST /api/users/me/delete로 넘기고 받아들인 결과에 auth cookie를 지운다', async () => {
    const fetchMock = stubJsonFetch(ACCEPTED, 201);

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/users/me/delete');
    const init = firstFetchInit(fetchMock);
    expect(init).toEqual(expect.objectContaining({ method: 'POST', cache: 'no-store' }));
    expect(JSON.parse(String(init.body))).toEqual({ password: 'pass1234' });
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new Headers(init.headers).get('cookie')).toBeNull();
    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual(ACCEPTED);
    expectAuthCookiesCleared(response);
  });

  it('고른 탈퇴 이유가 있으면 비밀번호와 함께 넘긴다', async () => {
    const fetchMock = stubJsonFetch(ACCEPTED, 201);

    const response = await deleteAccount(
      deletionRequest({ password: 'pass1234', reason: 'PRIVACY_CONCERN' }),
    );

    expect(response.status).toBe(201);
    expect(JSON.parse(String(firstFetchInit(fetchMock).body))).toEqual({
      password: 'pass1234',
      reason: 'PRIVACY_CONCERN',
    });
  });

  it('그 밖의 이유에 쓴 글은 이유와 함께 넘긴다', async () => {
    const fetchMock = stubJsonFetch(ACCEPTED, 201);
    const body = { password: 'pass1234', reason: 'OTHER', note: '직접 쓴 글' };

    const response = await deleteAccount(deletionRequest(body));

    expect(response.status).toBe(201);
    expect(JSON.parse(String(firstFetchInit(fetchMock).body))).toEqual(body);
  });

  it('글을 받는지는 Bearer와 함께 GET /api/users/me/delete에 묻고 그 답만 넘긴다', async () => {
    const fetchMock = stubJsonFetch({ takesNote: true }, 200);

    const response = await readDeletionForm(formRequest());

    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/users/me/delete');
    const init = firstFetchInit(fetchMock);
    expect(init).toEqual(expect.objectContaining({ method: 'GET', cache: 'no-store' }));
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ takesNote: true });
  });

  it('글을 받는지 묻는 답이 contract와 다르면 502로 답하고 cookie를 지우지 않는다', async () => {
    stubJsonFetch({ takesNote: 'yes' }, 200);

    const response = await readDeletionForm(formRequest());

    expect(response.status).toBe(502);
    expectAuthCookiesKept(response);
  });

  it.each([
    ['다른 이유에 글이 붙은 body', { password: 'pass1234', reason: 'HARD_TO_USE', note: '글' }],
    ['보기에 없는 탈퇴 이유가 든 body', { password: 'pass1234', reason: 'something-else' }],
    ['다른 field가 섞인 body', { password: 'pass1234', userId: 'someone-else' }],
    ['비밀번호가 빈 body', { password: '' }],
    ['비밀번호가 없는 body', {}],
    ['JSON이 아닌 body', 'password=pass1234'],
  ])('%s는 upstream에 넘기지 않고 400으로 답하며 cookie를 지우지 않는다', async (_label, body) => {
    const fetchMock = stubJsonFetch(ACCEPTED, 201);

    const response = await deleteAccount(deletionRequest(body));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      code: 'INVALID_ACCOUNT_DELETION_REQUEST',
    });
    expectAuthCookiesKept(response);
  });

  it.each([
    [400, 'ACCOUNT_DELETION_PASSWORD_MISMATCH', '비밀번호가 일치하지 않습니다.'],
    [500, 'INTERNAL_SERVER_ERROR', '잠시 후 다시 시도해 주세요.'],
  ])(
    'upstream %i 거절은 안전한 오류 field만 같은 status로 넘기고 cookie를 지우지 않는다',
    async (status, code, error) => {
      stubJsonFetch(
        { success: false, statusCode: status, code, error, path: '/api/users/me/delete' },
        status,
      );

      const response = await deleteAccount(deletionRequest({ password: 'wrong-pass' }));

      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({ success: false, code, error });
      expectAuthCookiesKept(response);
    },
  );

  it('운영 점검용(합성) 계정의 탈퇴 거절(403 AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED)은 code를 그대로 넘기고 cookie를 지우지 않는다', async () => {
    stubJsonFetch(
      {
        success: false,
        statusCode: 403,
        code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED',
        error: '이 계정으로는 할 수 없는 요청입니다.',
        path: '/api/users/me/delete',
      },
      403,
    );

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED',
      error: '이 계정으로는 할 수 없는 요청입니다.',
    });
    expectAuthCookiesKept(response);
  });

  it('받아들인 응답이 탈퇴 contract와 달라도 탈퇴는 끝났으니 cookie를 지우고 502로 답한다', async () => {
    stubJsonFetch(
      { state: 'DELETED', deletedAt: ACCEPTED.deletedAt, retentionEndsAt: 'later' },
      201,
    );

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
    expectAuthCookiesCleared(response);
  });

  it('upstream이 응답하지 않으면 cookie를 지우지 않고 서비스 불가로 답한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    const response = await deleteAccount(deletionRequest({ password: 'pass1234' }));

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_UNAVAILABLE',
    });
    expectAuthCookiesKept(response);
  });
});
