import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi, authApi } from '..';

// The recovery address's and the email finding's calls: the typed address and the code go in the body only, never in
// the path (access logs keep paths).
const ADDRESS = 'roommate@example.com';

function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetchMock = vi.fn(
    async (_path: string, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return () => {
    const [path, init] = fetchMock.mock.calls[0]!;
    return {
      call: `${init?.method} ${path}`,
      ...(init?.body === undefined ? {} : { body: JSON.parse(String(init.body)) as unknown }),
    };
  };
}

describe('the recovery address and email finding calls', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the address kept', async () => {
    const sent = answer(200, { status: 'REGISTERED', email: ADDRESS });
    await expect(accountApi.readRecoveryEmail()).resolves.toEqual({
      ok: true,
      data: { status: 'REGISTERED', email: ADDRESS },
    });
    expect(sent()).toEqual({ call: 'GET /api/auth/recovery-email' });
  });

  it.each([
    ['a first address with the consent', true, { email: ADDRESS, consent: true }],
    ['a change without it', false, { email: ADDRESS }],
  ])('asks for the code of %s', async (_what, consent, body) => {
    const sent = answer(200, { success: true });
    await expect(accountApi.sendRecoveryEmailCode(ADDRESS, consent)).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(sent()).toEqual({ call: 'POST /api/auth/recovery-email/code', body });
  });

  it('keeps the address with the code and says whether it replaced one', async () => {
    const sent = answer(200, { success: true, email: ADDRESS, replaced: true });
    await expect(accountApi.saveRecoveryEmail(ADDRESS, '123456')).resolves.toEqual({
      ok: true,
      data: { email: ADDRESS, replaced: true },
    });
    expect(sent()).toEqual({
      call: 'POST /api/auth/recovery-email',
      body: { email: ADDRESS, code: '123456' },
    });
  });

  it('gives the code of a refusal and the wait of a limit', async () => {
    answer(200, { success: false, code: 'AUTH_RECOVERY_EMAIL_IN_USE', error: 'x' });
    await expect(accountApi.saveRecoveryEmail(ADDRESS, '123456')).resolves.toMatchObject({
      ok: false,
      code: 'AUTH_RECOVERY_EMAIL_IN_USE',
    });
    answer(429, { success: false, code: 'TOO_MANY_REQUESTS' }, { 'Retry-After': '24' });
    await expect(accountApi.sendRecoveryEmailCode(ADDRESS, true)).resolves.toMatchObject({
      ok: false,
      status: 429,
      retryAfterSeconds: 24,
    });
  });

  it('deletes the address', async () => {
    const sent = answer(200, { success: true });
    await expect(accountApi.deleteRecoveryEmail()).resolves.toEqual({ ok: true, data: null });
    expect(sent()).toEqual({ call: 'DELETE /api/auth/recovery-email' });
  });

  it('finds the login address with the code sent to the recovery address', async () => {
    let sent = answer(200, { success: true });
    await expect(authApi.sendFindEmailCode(ADDRESS)).resolves.toMatchObject({ success: true });
    expect(sent()).toEqual({ call: 'POST /api/auth/find-email/code', body: { email: ADDRESS } });

    sent = answer(200, { success: true, loginEmail: 'student@kangwon.ac.kr' });
    await expect(authApi.verifyFindEmailCode(ADDRESS, '123456')).resolves.toEqual({
      success: true,
      answer: 'student@kangwon.ac.kr',
    });
    expect(sent()).toEqual({
      call: 'POST /api/auth/find-email/verify',
      body: { email: ADDRESS, code: '123456' },
    });
  });

  it('takes a success without a login address as a failure', async () => {
    answer(200, { success: true });
    await expect(authApi.verifyFindEmailCode(ADDRESS, '123456')).resolves.toMatchObject({
      success: false,
    });
  });
});
