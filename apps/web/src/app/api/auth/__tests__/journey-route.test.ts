import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as postJourneySignal } from '../journey/route';

const EDGE_IP = '203.0.113.10';
const CALLER_IP = '198.51.100.77';
const COOKIE = `dormduri_session=v1.session-access.${'a'.repeat(43)}`;
const AUTHORIZATION = `Bearer v1.session-access.${'b'.repeat(43)}`;

function request(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/auth/journey', {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=UTF-8',
      'x-forwarded-for': EDGE_IP,
      'user-agent': 'vitest',
      cookie: COOKIE,
      authorization: AUTHORIZATION,
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function upstreamCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map(([url, init]) => {
    const { method, headers, body } = init as RequestInit;
    return { url, method, headers: headers as Record<string, string>, body };
  });
}

describe('auth journey signal BFF route', () => {
  const fetchMock = vi.fn(async () => Response.json({ success: true }));
  const logged: string[] = [];

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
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
    fetchMock.mockClear();
    logged.splice(0);
  });

  it('단계 이름만 API 집계 endpoint로 넘기고 cookie·authorization은 넘기지 않는다', async () => {
    const response = await postJourneySignal(request({ step: 'signup_legal_consent_left' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    const [call, ...others] = upstreamCalls(fetchMock);
    expect(others).toEqual([]);
    expect(call).toMatchObject({
      url: 'http://localhost:4000/auth/journey/signal',
      method: 'POST',
      body: JSON.stringify({ step: 'signup_legal_consent_left' }),
    });
    const headerNames = Object.keys(call!.headers).map((name) => name.toLowerCase());
    expect(headerNames).not.toContain('cookie');
    expect(headerNames).not.toContain('authorization');
    expect(JSON.stringify(call!.headers)).not.toContain(COOKIE);
    expect(JSON.stringify(call!.headers)).not.toContain(AUTHORIZATION);
  });

  it('방문자 주소는 공개 edge가 쓴 x-forwarded-for 한 값으로만 넘기고 호출자가 보낸 forwarding header는 버린다', async () => {
    await postJourneySignal(
      request(
        { step: 'login_entered' },
        {
          'x-real-ip': CALLER_IP,
          forwarded: `for=${CALLER_IP}`,
          'x-forwarded-host': 'attacker.example',
          'x-forwarded-proto': 'http',
        },
      ),
    );
    await postJourneySignal(
      request({ step: 'login_entered' }, { 'x-forwarded-for': `${CALLER_IP}, ${EDGE_IP}` }),
    );

    const [single, chain] = upstreamCalls(fetchMock);
    expect(single!.headers['x-forwarded-for']).toBe(EDGE_IP);
    const singleNames = Object.keys(single!.headers).map((name) => name.toLowerCase());
    for (const forwarding of ['x-real-ip', 'forwarded', 'x-forwarded-host', 'x-forwarded-proto']) {
      expect(singleNames).not.toContain(forwarding);
    }
    expect(JSON.stringify(single!.headers)).not.toContain(CALLER_IP);
    // A chain is not the one address the edge writes, so no address goes on and the API counts it under the BFF's.
    expect(Object.keys(chain!.headers).map((name) => name.toLowerCase())).not.toContain(
      'x-forwarded-for',
    );
  });

  it.each([
    ['목록 밖 단계', { step: 'signup_complete_entered' }],
    ['단계 밖 field', { step: 'login_entered', userId: 'user-1' }],
    ['JSON이 아닌 body', 'login_entered'],
  ])('%s는 400으로 거부하고 API로 보내지 않는다', async (_label, body) => {
    const response = await postJourneySignal(request(body));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('BFF log에 IP·cookie·authorization이 남지 않는다', async () => {
    await postJourneySignal(request({ step: 'password_change_left' }));
    fetchMock.mockResolvedValueOnce(Response.json({ success: false }, { status: 429 }));
    await postJourneySignal(request({ step: 'password_change_left' }));
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await postJourneySignal(request({ step: 'password_change_left' }));

    expect(logged.join('\n')).toContain('auth.journey.signal');
    for (const secret of [EDGE_IP, COOKIE, AUTHORIZATION]) {
      expect(logged.join('\n')).not.toContain(secret);
    }
  });
});
