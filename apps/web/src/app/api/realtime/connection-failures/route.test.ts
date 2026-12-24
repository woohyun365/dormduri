import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST } from './route';

const EDGE_IP = '203.0.113.10';
const AUTH_TOKEN = `v1.session-user.${'a'.repeat(43)}`;
const AUTHORIZATION = `Bearer v1.session-user.${'b'.repeat(43)}`;

function failureRequest(body: unknown, headers: Record<string, string> = {}) {
  return createBffRequest('/api/realtime/connection-failures', {
    method: 'POST',
    headers: {
      // What a beacon sends a string body as.
      'Content-Type': 'text/plain;charset=UTF-8',
      'x-forwarded-for': EDGE_IP,
      Cookie: `auth-token=${AUTH_TOKEN}`,
      Authorization: AUTHORIZATION,
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('realtime connection failure BFF route', () => {
  const logged: string[] = [];

  beforeEach(() => {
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

  it('이유만 JSON으로 API에 넘기고 cookie·Authorization은 넘기지 않는다', async () => {
    const fetchMock = stubJsonFetch({ success: true });

    const response = await POST(failureRequest({ reason: 'WEBSOCKET_ERROR' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(firstFetchInput(fetchMock)).toBe(
      'http://localhost:4000/api/realtime/connection-failures',
    );
    const init = firstFetchInit(fetchMock);
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ reason: 'WEBSOCKET_ERROR' }));
    const headers = new Headers(init.headers);
    // The API parses JSON bodies only; the beacon's text/plain would reach it as no body.
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-forwarded-for')).toBe(EDGE_IP);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('authorization')).toBe(false);
  });

  it.each([
    ['목록 밖 이유', { reason: 'websocket_error' }],
    ['이유 밖 field', { reason: 'WEBSOCKET_ERROR', userId: 'user-1' }],
    ['JSON이 아닌 body', 'WEBSOCKET_ERROR'],
  ])('%s는 400으로 거부하고 API로 보내지 않는다', async (_label, body) => {
    const fetchMock = stubJsonFetch({ success: true });

    const response = await POST(failureRequest(body));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('다른 출처에서 온 신호는 403으로 거부하고 API로 보내지 않는다', async () => {
    const fetchMock = stubJsonFetch({ success: true });

    const response = await POST(
      failureRequest(
        { reason: 'WEBSOCKET_ERROR' },
        { Origin: 'https://foreign.example.net', 'Sec-Fetch-Site': 'cross-site' },
      ),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ success: false, code: 'FORBIDDEN_ORIGIN' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('API의 429를 그대로 넘기고 BFF log에 주소와 session token을 남기지 않는다', async () => {
    stubJsonFetch({ success: false, code: 'TOO_MANY_REQUESTS' }, 429);

    const response = await POST(failureRequest({ reason: 'CONNECT_TIMEOUT' }));

    expect(response.status).toBe(429);
    expect(logged.join('\n')).toContain('realtime.connection_failure.report');
    for (const secret of [EDGE_IP, AUTH_TOKEN, AUTHORIZATION]) {
      expect(logged.join('\n')).not.toContain(secret);
    }
  });
});
