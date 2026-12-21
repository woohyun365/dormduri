import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { makeCurrentUser } from '@/test/current-user';
import { GET, PATCH } from './route';

const AUTH_TOKEN = `v1.session-user.${'a'.repeat(43)}`;
const signedInHeaders = { Cookie: `auth-token=${AUTH_TOKEN}`, 'Content-Type': 'application/json' };

const patchRequest = (body: string) =>
  createBffRequest('/api/users/me', { method: 'PATCH', headers: signedInHeaders, body });

const noOp = { attempted: false, changed: false, noOpReason: null };
const updated = {
  currentUser: makeCurrentUser({ displayIdentity: { nickname: '감자두리' } }),
  mutation: {
    displayIdentity: { attempted: true, changed: true, noOpReason: null },
    academicIdentity: noOp,
  },
};

describe('current-user BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('회원 정보를 cookie 인증으로 읽고 upstream 응답을 cache하지 않는다', async () => {
    const fetchMock = stubJsonFetch(makeCurrentUser());

    const response = await GET(createBffRequest('/api/users/me', { headers: signedInHeaders }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(makeCurrentUser());
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/users/me');
    expect(firstFetchInit(fetchMock)).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${AUTH_TOKEN}` },
    });
  });

  it('닉네임 변경을 upstream PATCH로 전달한다', async () => {
    const fetchMock = stubJsonFetch(updated);

    const response = await PATCH(patchRequest('{"displayIdentity":{"nickname":"감자두리"}}'));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(updated);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/users/me');
    expect(firstFetchInit(fetchMock)).toMatchObject({
      method: 'PATCH',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${AUTH_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayIdentity: { nickname: '감자두리' } }),
    });
  });

  it.each([
    ['JSON이 아닌 body', '{"displayIdentity"'],
    ['계약에 없는 field', '{"campus":"SAMCHEOK"}'],
    ['학적 값이 하나뿐인 body', '{"academicIdentity":{"birthYear":2004}}'],
  ])('%s는 upstream 호출 전에 거절한다', async (_name, body) => {
    const fetchMock = stubJsonFetch(updated);

    const response = await PATCH(patchRequest(body));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_REQUEST_BODY_INVALID',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [409, 'NICKNAME_ALREADY_TAKEN'],
    [409, 'ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED'],
  ])('upstream 거절(%i %s)의 status와 code를 그대로 돌려준다', async (status, code) => {
    stubJsonFetch({ success: false, code }, status);

    const response = await PATCH(patchRequest('{"displayIdentity":{"nickname":"감자두리"}}'));

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ code });
  });

  it('계약과 다른 성공 응답은 502로 바꾼다', async () => {
    stubJsonFetch({ user: { id: 'user-1' } });
    const read = await GET(createBffRequest('/api/users/me', { headers: signedInHeaders }));
    expect(read.status).toBe(502);

    stubJsonFetch(makeCurrentUser());
    const saved = await PATCH(patchRequest('{"displayIdentity":{"nickname":"감자두리"}}'));
    expect(saved.status).toBe(502);
    await expect(saved.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_INVALID',
    });
  });
});
