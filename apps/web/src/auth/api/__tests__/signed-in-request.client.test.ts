import { afterEach, describe, expect, it, vi } from 'vitest';
import { signedInRequest } from '..';

const schema = {
  safeParse: (value: unknown) =>
    typeof value === 'object' && value !== null && 'name' in value
      ? ({ success: true, data: value } as const)
      : ({ success: false } as const),
};

function replies(byPath: Record<string, [status: number, body: unknown][]>) {
  const fetchMock = vi.fn(async (path: string, _init?: RequestInit) => {
    const reply = byPath[path]?.shift();
    if (!reply) throw new Error(`no reply left for ${path}`);
    return new Response(JSON.stringify(reply[1]), {
      status: reply[0],
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const signedIn = {
  status: 'authenticated',
  user: {
    id: 'user-1',
    email: 'member@example.com',
    nickname: '곰두리',
    gender: 'F',
    campus: 'CHUNCHEON',
  },
};

// The one signed-in call the pages outside src/auth make: the account calls' rules (session renewal, refusals, the
// contract check) for any path.
describe('signedInRequest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads without a stored copy and gives the parsed answer', async () => {
    const fetchMock = replies({ '/api/thing': [[200, { name: '가' }]] });

    await expect(signedInRequest('/api/thing', schema)).resolves.toEqual({
      ok: true,
      data: { name: '가' },
    });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toMatchObject({ method: 'GET', cache: 'no-store' });
    expect(init?.body).toBeUndefined();
  });

  it('sends a body as JSON', async () => {
    const fetchMock = replies({ '/api/thing': [[200, { name: '가' }]] });

    await signedInRequest('/api/thing', schema, { method: 'PATCH', body: { name: '나' } });

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name":"나"}',
    });
  });

  it('gives a refusal its status, code and wait', async () => {
    replies({ '/api/thing': [[429, { code: 'RATE_LIMITED', retryAfterSeconds: 30 }]] });

    await expect(signedInRequest('/api/thing', schema)).resolves.toEqual({
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSeconds: 30,
    });
  });

  it('refuses an answer that is not the contract', async () => {
    replies({ '/api/thing': [[200, {}]] });

    await expect(signedInRequest('/api/thing', schema)).resolves.toEqual({
      ok: false,
      status: 502,
      code: 'BFF_RESPONSE_INVALID',
    });
  });

  it('asks the session check once after a 401 and makes the call again', async () => {
    const fetchMock = replies({
      '/api/thing': [
        [401, { code: 'AUTH_REQUIRED' }],
        [200, { name: '가' }],
      ],
      '/api/auth/session/resolve': [[200, signedIn]],
    });

    await expect(signedInRequest('/api/thing', schema)).resolves.toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws when the request did not reach the BFF', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

    await expect(signedInRequest('/api/thing', schema)).rejects.toThrow('offline');
  });
});
