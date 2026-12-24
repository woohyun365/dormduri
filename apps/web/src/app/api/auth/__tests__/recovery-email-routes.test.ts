import { afterEach, describe, expect, it, vi } from 'vitest';
import { getWebEnv } from '@/config/env';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST as sendFindEmailCode } from '../find-email/code/route';
import { POST as verifyFindEmail } from '../find-email/verify/route';
import { POST as sendRecoveryEmailCode } from '../recovery-email/code/route';
import {
  DELETE as deleteRecoveryEmail,
  GET as readRecoveryEmail,
  POST as saveRecoveryEmail,
} from '../recovery-email/route';

// The recovery address (AU-R159) and the email finding (AU-R160) through the BFF: what goes to the API, what comes back
// and that a write comes from the app's own page only (AU-R23).
const ACCESS_TOKEN = `v1.recovery-access.${'a'.repeat(43)}`;
const ADDRESS = 'roommate@example.com';
const API = 'http://localhost:4000';

function request(path: string, method: string, body?: unknown, origin?: string) {
  return createBffRequest(path, {
    method,
    headers: {
      Cookie: `auth-token=${ACCESS_TOKEN}`,
      ...(origin ? { Origin: origin } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const member = [
  {
    name: 'GET recovery-email',
    route: readRecoveryEmail,
    path: '/auth/recovery-email',
    method: 'GET',
    body: undefined,
    answer: { status: 'REGISTERED', email: ADDRESS },
  },
  {
    name: 'POST recovery-email',
    route: saveRecoveryEmail,
    path: '/auth/recovery-email',
    method: 'POST',
    body: { email: ADDRESS, code: '123456' },
    answer: { success: true, email: ADDRESS, replaced: false },
  },
  {
    name: 'DELETE recovery-email',
    route: deleteRecoveryEmail,
    path: '/auth/recovery-email',
    method: 'DELETE',
    body: undefined,
    answer: { success: true },
  },
  {
    name: 'POST recovery-email/code',
    route: sendRecoveryEmailCode,
    path: '/auth/recovery-email/code',
    method: 'POST',
    body: { email: ADDRESS, consent: true },
    answer: { success: true },
  },
] as const;
const open = [
  {
    name: 'POST find-email/code',
    route: sendFindEmailCode,
    path: '/auth/find-email/code',
    method: 'POST',
    body: { email: ADDRESS },
    answer: { success: true },
  },
  {
    name: 'POST find-email/verify',
    route: verifyFindEmail,
    path: '/auth/find-email/verify',
    method: 'POST',
    body: { email: ADDRESS, code: '123456' },
    answer: { success: true, loginEmail: 'student@kangwon.ac.kr' },
  },
] as const;
const all = [...member, ...open];
const writes = all.filter(({ method }) => method !== 'GET');

describe('recovery address and email finding BFF routes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(all)('$name sends its fields to $path and gives the answer back', async (route) => {
    const fetchMock = stubJsonFetch(route.answer);
    const response = await route.route(request('/api/any', route.method, route.body));

    expect(firstFetchInput(fetchMock)).toBe(`${API}${route.path}`);
    const init = firstFetchInit(fetchMock);
    expect(init.method).toBe(route.method);
    expect(init.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(route.body);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    await expect(response.json()).resolves.toEqual(route.answer);
  });

  it.each(member)('$name carries the access cookie as the bearer', async ({ route, ...rest }) => {
    const fetchMock = stubJsonFetch(rest.answer);
    await route(request('/api/any', rest.method, rest.body));
    expect(new Headers(firstFetchInit(fetchMock).headers).get('Authorization')).toBe(
      `Bearer ${ACCESS_TOKEN}`,
    );
  });

  it.each(open)('$name carries no login', async ({ route, ...rest }) => {
    const fetchMock = stubJsonFetch(rest.answer);
    await route(request('/api/any', rest.method, rest.body));
    const headers = new Headers(firstFetchInit(fetchMock).headers);
    expect(headers.get('Authorization')).toBeNull();
    expect(headers.get('Cookie')).toBeNull();
  });

  it.each(writes)("$name refuses another site's request before the API", async (route) => {
    const fetchMock = stubJsonFetch(route.answer);
    const refused = await route.route(
      request('/api/any', route.method, route.body, 'https://evil.example'),
    );
    expect(refused.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();

    const own = new URL(getWebEnv().appUrl).origin;
    await route.route(request('/api/any', route.method, route.body, own));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(all)('$name answers 502 for an answer outside the contract', async (route) => {
    stubJsonFetch({ ...route.answer, internalNote: 'x' });
    const response = await route.route(request('/api/any', route.method, route.body));
    expect(response.status).toBe(502);
    await expect(response.text()).resolves.not.toContain('internalNote');
  });

  it.each(writes.filter(({ body }) => body !== undefined))(
    '$name refuses a body with another field before the API',
    async (route) => {
      const fetchMock = stubJsonFetch(route.answer);
      const response = await route.route(
        request('/api/any', route.method, { ...route.body, userId: 'user-2' }),
      );
      expect(response.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    [saveRecoveryEmail, 'AUTH_RECOVERY_EMAIL_IN_USE', { email: ADDRESS, code: '123456' }],
    [sendRecoveryEmailCode, 'AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS', { email: ADDRESS }],
    [sendRecoveryEmailCode, 'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED', { email: ADDRESS }],
    [verifyFindEmail, 'AUTH_VERIFICATION_CODE_INVALID', { email: ADDRESS, code: '123456' }],
  ])('passes the refusal the screen words, %#', async (route, code, body) => {
    stubJsonFetch({ success: false, code, error: '안 됨' });
    const response = await route(request('/api/any', 'POST', body));
    await expect(response.json()).resolves.toMatchObject({ success: false, code });
  });

  it('passes a request limit with its wait', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ success: false, code: 'AUTH_CODE_REQUEST_THROTTLED' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '24' },
          }),
      ),
    );
    const response = await sendFindEmailCode(request('/api/any', 'POST', { email: ADDRESS }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('24');
  });
});
