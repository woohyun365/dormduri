import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '../client';
import { signedInRequest } from '../signed-in-request';

const answers = (status: number, retryAfter: string | null, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(body, { status, headers: retryAfter ? { 'Retry-After': retryAfter } : {} }),
    ),
  );
const unavailable = { status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' };
const any = { safeParse: (data: unknown) => ({ success: true as const, data }) };

// How long a wait the answers without an answer ask for (@/connection/untilConnected.ts keeps to it).
describe('the wait an unanswered call asks for', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a limit when the session check itself tells it', async () => {
    answers(503, '30', unavailable);
    await expect(authApi.resolveSession()).resolves.toEqual({
      ...unavailable,
      asked: { seconds: 30, limited: true },
    });
  });

  it('is none when the session check names no time', async () => {
    answers(503, null, unavailable);
    await expect(authApi.resolveSession()).resolves.toEqual(unavailable);
  });

  it('goes with a read the server before the BFF refused, and is no wait of a form', async () => {
    answers(503, '3600', { message: 'closed' });
    await expect(signedInRequest('/api/users/me', any)).resolves.toEqual({
      ok: false,
      status: 503,
      closedSeconds: 3600,
    });
  });

  it('does not go with a refusal of the service', async () => {
    answers(503, '60', { code: 'SERVICE_REFUSED' });
    await expect(signedInRequest('/api/users/me', any)).resolves.toEqual({
      ok: false,
      status: 503,
      code: 'SERVICE_REFUSED',
    });
  });
});
