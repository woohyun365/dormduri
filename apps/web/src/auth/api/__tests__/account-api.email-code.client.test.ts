import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '..';

// The email-code password change's calls (VP-30): no request names an address, and none of the answers carries the
// change grant, which stays in the BFF's cookie.
function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetchMock = vi.fn(
    async (_path: string, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('accountApi email-code password change', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for the code with no body and keeps the wait of a limit', async () => {
    const fetchMock = answer(200, { success: true });
    await expect(accountApi.sendChangePasswordCode()).resolves.toEqual({ ok: true, data: null });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/send-change-password-code',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fetchMock.mock.calls[0]![1]?.body).toBeUndefined();

    answer(429, { success: false, code: 'AUTH_CODE_REQUEST_THROTTLED' }, { 'Retry-After': '24' });
    await expect(accountApi.sendChangePasswordCode()).resolves.toMatchObject({
      ok: false,
      status: 429,
      code: 'AUTH_CODE_REQUEST_THROTTLED',
      retryAfterSeconds: 24,
    });
  });

  it('checks the code alone and reads a refusal in a success status as a refusal', async () => {
    const fetchMock = answer(200, { success: true, grantExpiresInSeconds: 900 });
    await expect(accountApi.verifyChangePasswordCode('123456')).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/verify-change-password-code',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: '123456' }) }),
    );

    answer(200, { success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' });
    await expect(accountApi.verifyChangePasswordCode('000000')).resolves.toEqual({
      ok: false,
      status: 200,
      code: 'AUTH_VERIFICATION_CODE_INVALID',
    });
  });

  it('sends the new password alone and keeps the field reason of a refusal', async () => {
    const fetchMock = answer(200, { success: true });
    await expect(accountApi.changePasswordWithEmailCode('new-pass-22')).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/change-password/email-code',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ newPassword: 'new-pass-22' }),
      }),
    );

    answer(200, {
      success: false,
      code: 'AUTH_PASSWORD_UNCHANGED',
      fieldErrors: { newPassword: '지금 비밀번호와 다른 비밀번호를 입력해 주세요.' },
    });
    await expect(accountApi.changePasswordWithEmailCode('same-pass-1')).resolves.toEqual({
      ok: false,
      status: 200,
      code: 'AUTH_PASSWORD_UNCHANGED',
      fieldErrors: { newPassword: '지금 비밀번호와 다른 비밀번호를 입력해 주세요.' },
    });
  });
});
