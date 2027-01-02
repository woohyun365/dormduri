import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { makeCurrentUser } from '@/test/current-user';
import { GET, PATCH } from './route';

const AUTH_TOKEN = `v1.session-user.${'a'.repeat(43)}`;
const UPSTREAM = 'http://localhost:4000/api/users/me/profile-basics';
const headers = { Cookie: `auth-token=${AUTH_TOKEN}`, 'Content-Type': 'application/json' };
const PATH = '/api/users/me/profile-basics';
const save = (body: string) => PATCH(createBffRequest(PATH, { method: 'PATCH', headers, body }));

describe('current-user profile basics BFF route', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('고칠 수 있는지 읽어 돌려준다', async () => {
    const state = { campusBlock: 'OPERATOR_GRANT_REQUIRED', genderBlock: null };
    const fetchMock = stubJsonFetch(state);

    const response = await GET(createBffRequest(PATH, { headers }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(state);
    expect(firstFetchInput(fetchMock)).toBe(UPSTREAM);
  });

  it.each([{ gender: 'F' }, { campus: 'SAMCHEOK', collegeCode: 'SAMCHEOK_ENGINEERING' }])(
    '정정을 cookie 인증과 함께 전달하고 회원 정보를 돌려준다: %o',
    async (correction) => {
      const fetchMock = stubJsonFetch(makeCurrentUser());

      const response = await save(JSON.stringify(correction));

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual(makeCurrentUser());
      expect(firstFetchInput(fetchMock)).toBe(UPSTREAM);
      expect(firstFetchInit(fetchMock)).toMatchObject({
        method: 'PATCH',
        headers: { Authorization: `Bearer ${AUTH_TOKEN}` },
        body: JSON.stringify(correction),
      });
    },
  );

  it.each(['{', '{}', '{"campus":"SAMCHEOK"}', '{"gender":"F","userId":"user-2"}'])(
    '계약과 다른 body(%s)는 upstream 호출 전에 거절한다',
    async (body) => {
      const fetchMock = stubJsonFetch(makeCurrentUser());

      const response = await save(body);

      expect(response.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('거절 code는 그대로, 계약과 다른 성공 응답은 502로 돌려준다', async () => {
    stubJsonFetch({ success: false, code: 'PROFILE_BASICS_GRANT_REQUIRED' }, 409);
    const refusal = await save('{"gender":"F"}');
    expect(refusal.status).toBe(409);
    await expect(refusal.json()).resolves.toMatchObject({ code: 'PROFILE_BASICS_GRANT_REQUIRED' });

    stubJsonFetch({ changed: true });
    expect((await save('{"gender":"F"}')).status).toBe(502);
  });
});
