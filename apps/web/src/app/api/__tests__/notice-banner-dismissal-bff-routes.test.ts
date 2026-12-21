import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveAuthCookieNames } from '@/config/auth-cookie.config';
import { getWebEnv } from '@/config/env';
import { createBffRequest, firstFetchInput, firstFetchInit, stubJsonFetch } from '@/test/bff-route';
import { GET as getBanner } from '../notices/banner/route';
import { GET as listDismissals, POST as dismiss } from '../notices/dismissals/route';

const iso = '2026-07-03T00:00:00.000Z';
const appOrigin = new URL(getWebEnv().appUrl).origin;
const sessionCookie = `${resolveAuthCookieNames().access}=member-token`;

const bannerNotice = {
  id: 'notice-1',
  title: '점검 예고',
  summary: '새벽에 점검합니다.',
  severity: 'MAINTENANCE',
  publishedAt: iso,
  expiresAt: null,
  maintenanceStartsAt: iso,
  maintenanceEndsAt: '2026-07-03T02:00:00.000Z',
  createdAt: iso,
  updatedAt: iso,
};

function dismissRequest(headers: Record<string, string> = {}, body = '{"noticeId":"notice-1"}') {
  return createBffRequest('/api/notices/dismissals', {
    method: 'POST',
    headers: { cookie: sessionCookie, 'Content-Type': 'application/json', ...headers },
    body,
  });
}

function stubNoContentFetch() {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('notice banner and dismissal BFF routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('띠 묶음은 session 없이 공개 upstream에 전달하고, 계약 밖 응답은 막는다', async () => {
    const fetchMock = stubJsonFetch({ items: [bannerNotice] });
    const request = createBffRequest('/api/notices/banner', { headers: { cookie: sessionCookie } });

    const response = await getBanner(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ items: [bannerNotice] });
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/notices/banner');
    expect(firstFetchInit(fetchMock).headers).not.toHaveProperty('Authorization');

    stubJsonFetch({ items: [{ ...bannerNotice, body: '띠에 섞이면 안 되는 본문' }] });
    expect((await getBanner(request)).status).toBe(502);
  });

  it('닫기 기록은 회원 session으로 읽는다', async () => {
    const fetchMock = stubJsonFetch({ noticeIds: ['notice-1'] });

    const response = await listDismissals(
      createBffRequest('/api/notices/dismissals', { headers: { cookie: sessionCookie } }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ noticeIds: ['notice-1'] });
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/notices/dismissals');
    expect(firstFetchInit(fetchMock).headers).toMatchObject({
      Authorization: 'Bearer member-token',
    });
  });

  it('점검용(합성) 계정의 거부만 빈 기록으로 바꾸고 다른 오류는 그대로 넘긴다', async () => {
    stubJsonFetch({ success: false, code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' }, 403);
    const synthetic = await listDismissals(createBffRequest('/api/notices/dismissals'));
    expect(synthetic.status).toBe(200);
    await expect(synthetic.json()).resolves.toEqual({ noticeIds: [] });

    for (const [status, code] of [
      [403, 'LEGAL_RECONSENT_REQUIRED'],
      [401, 'AUTH_UNAUTHORIZED'],
      [500, 'INTERNAL_SERVER_ERROR'],
    ] as const) {
      stubJsonFetch({ success: false, code }, status);
      const response = await listDismissals(createBffRequest('/api/notices/dismissals'));
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ code });
    }
  });

  it.each([
    ['세 header가 모두 없음', {}],
    ['같은 출처', { Origin: appOrigin, 'Sec-Fetch-Site': 'same-origin' }],
    ['Origin 없이 같은 출처의 Referer', { Referer: `${appOrigin}/main` }],
  ])('닫기는 우리 화면의 요청을 회원 session으로 전달한다: %s', async (_name, headers) => {
    const fetchMock = stubNoContentFetch();

    const response = await dismiss(dismissRequest(headers));

    expect(response.status).toBe(204);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/notices/dismissals');
    expect(firstFetchInit(fetchMock)).toMatchObject({
      method: 'POST',
      body: '{"noticeId":"notice-1"}',
      headers: { Authorization: 'Bearer member-token' },
    });
  });

  it.each([
    ['다른 출처', { Origin: 'https://evil.example' }],
    ['주소가 아닌 Origin: null', { Origin: 'null' }],
    ['읽히지 않는 Origin', { Origin: 'not a url' }],
    ['같은 Origin이라도 cross-site', { Origin: appOrigin, 'Sec-Fetch-Site': 'cross-site' }],
    ['Origin 없이 다른 출처의 Referer', { Referer: 'https://evil.example/page' }],
  ])('닫기는 다른 곳에서 온 요청을 upstream 호출 없이 거부한다: %s', async (_name, headers) => {
    const fetchMock = stubNoContentFetch();

    const response = await dismiss(dismissRequest(headers));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ success: false, code: 'FORBIDDEN_ORIGIN' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['', 'not json', '{}', '{"noticeId":" "}', '{"noticeId":"a","userId":"b"}'])(
    '닫기는 계약 밖 본문을 upstream 호출 없이 거부한다: %s',
    async (body) => {
      const fetchMock = stubNoContentFetch();

      const response = await dismiss(dismissRequest({}, body));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ code: 'BFF_REQUEST_BODY_INVALID' });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('닫을 수 없는 공지의 404는 code를 그대로 넘긴다', async () => {
    stubJsonFetch({ success: false, code: 'GLOBAL_NOTICE_NOT_FOUND' }, 404);

    const response = await dismiss(dismissRequest());

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ code: 'GLOBAL_NOTICE_NOT_FOUND' });
  });
});
