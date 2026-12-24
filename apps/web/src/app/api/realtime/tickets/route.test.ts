import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { realtimeBrowserTicketResponseSchema } from '@repo/shared/realtime';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST } from './route';

const AUTH_TOKEN = `v1.session-user.${'a'.repeat(43)}`;
const ISSUED = { ticket: 'T'.repeat(43), expiresAt: '2026-12-21T00:01:00.000Z' };

function ticketRequest() {
  return createBffRequest('/api/realtime/tickets', {
    method: 'POST',
    headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
  });
}

describe('realtime ticket BFF route', () => {
  const logged: string[] = [];

  beforeEach(() => {
    vi.stubEnv('WEB_APP_URL', 'https://app.example.com/web/');
    vi.stubEnv('WEB_BFF_OPERATIONAL_LOGGING_ENABLED', '1');
    vi.stubEnv('WEB_BFF_SUCCESS_SAMPLE_RATE', '1');
    for (const method of ['debug', 'info', 'log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      });
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    logged.splice(0);
  });

  it('로그인한 session으로 ticket을 받고 socket을 열 origin을 더해 돌려준다', async () => {
    const fetchMock = stubJsonFetch(ISSUED, 201);

    const response = await POST(ticketRequest());

    expect(response.status).toBe(201);
    const body: unknown = await response.json();
    expect(body).toEqual({ ...ISSUED, socketOrigin: 'https://app.example.com' });
    expect(realtimeBrowserTicketResponseSchema.safeParse(body).success).toBe(true);
    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/realtime/tickets');
    const init = firstFetchInit(fetchMock);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${AUTH_TOKEN}`);
    expect(headers.has('cookie')).toBe(false);
  });

  it('socket origin을 따로 주면 그 origin을 돌려준다', async () => {
    vi.stubEnv('DORMDURI_REALTIME_SOCKET_ORIGIN', 'http://127.0.0.1:4000');
    stubJsonFetch(ISSUED, 201);

    const response = await POST(ticketRequest());

    await expect(response.json()).resolves.toEqual({
      ...ISSUED,
      socketOrigin: 'http://127.0.0.1:4000',
    });
  });

  it.each([
    [401, { success: false, code: 'UNAUTHENTICATED' }],
    [429, { success: false, code: 'REALTIME_RATE_LIMITED', retryAfterSeconds: 30 }],
  ])('API의 %i 거부는 origin을 붙이지 않고 그대로 넘긴다', async (status, body) => {
    stubJsonFetch(body, status);

    const response = await POST(ticketRequest());

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual(body);
  });

  it('다른 출처에서 온 요청은 403으로 거부하고 API로 보내지 않는다', async () => {
    const fetchMock = stubJsonFetch(ISSUED, 201);

    const response = await POST(
      createBffRequest('/api/realtime/tickets', {
        method: 'POST',
        headers: {
          Cookie: `auth-token=${AUTH_TOKEN}`,
          Origin: 'https://foreign.example.net',
          'Sec-Fetch-Site': 'cross-site',
        },
      }),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ success: false, code: 'FORBIDDEN_ORIGIN' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('계약과 다른 API 응답은 502로 막는다', async () => {
    stubJsonFetch({ ...ISSUED, ticket: 'short' }, 201);

    const response = await POST(ticketRequest());

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_INVALID',
    });
  });

  it('BFF log에 ticket과 session token이 남지 않는다', async () => {
    stubJsonFetch(ISSUED, 201);
    await POST(ticketRequest());
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await POST(ticketRequest());

    // The requests were logged, so the absences below are read from a log that holds them.
    expect(logged.join('\n')).toContain('realtime.ticket.issue');
    expect(logged.join('\n')).not.toContain(ISSUED.ticket);
    expect(logged.join('\n')).not.toContain(AUTH_TOKEN);
  });
});
