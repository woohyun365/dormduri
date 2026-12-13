import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi, reconsentApi } from '..';

function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const device = {
  id: '00000000-0000-4000-8000-000000000001',
  clientKind: 'WEB',
  deviceName: 'Chrome · macOS',
  createdAt: '2026-12-01T00:00:00Z',
  lastUsedAt: '2026-12-09T06:02:00Z',
  current: true,
};

// The account and reconsent calls answer the data or the refusal's status, code and wait; the screen's model reads
// the refusal.
describe('account API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the device list and refuses an answer that is not the contract', async () => {
    const fetchMock = answer(200, { sessions: [device] });
    await expect(accountApi.listSessions()).resolves.toEqual({ ok: true, data: [device] });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/sessions',
      expect.objectContaining({ method: 'GET' }),
    );

    answer(200, { sessions: [{ id: 'x' }] });
    await expect(accountApi.listSessions()).resolves.toEqual({
      ok: false,
      status: 502,
      code: 'BFF_RESPONSE_INVALID',
    });
  });

  it('passes the reconsent gate refusal through as a status and code (API 403)', async () => {
    answer(403, { success: false, code: 'AUTH_RECONSENT_REQUIRED', error: '재동의 필요' });
    await expect(accountApi.listSessions()).resolves.toEqual({
      ok: false,
      status: 403,
      code: 'AUTH_RECONSENT_REQUIRED',
    });
  });

  it('ends another device by its id', async () => {
    const fetchMock = answer(200, { success: true });
    await expect(accountApi.revokeSession('a/b')).resolves.toEqual({ ok: true, data: null });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/sessions/a%2Fb',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('sends the password change and keeps the field reason and the wait of a refusal', async () => {
    const fetchMock = answer(200, { success: true });
    await expect(accountApi.changePassword('old-pass-1', 'new-pass-22')).resolves.toEqual({
      ok: true,
      data: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/change-password',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ currentPassword: 'old-pass-1', newPassword: 'new-pass-22' }),
      }),
    );

    answer(400, {
      success: false,
      code: 'AUTH_CURRENT_PASSWORD_INVALID',
      fieldErrors: { currentPassword: '현재 비밀번호가 올바르지 않습니다.' },
    });
    await expect(accountApi.changePassword('x', 'y')).resolves.toEqual({
      ok: false,
      status: 400,
      code: 'AUTH_CURRENT_PASSWORD_INVALID',
      fieldErrors: { currentPassword: '현재 비밀번호가 올바르지 않습니다.' },
    });

    answer(
      429,
      { success: false, code: 'AUTH_CHANGE_PASSWORD_THROTTLED' },
      { 'Retry-After': '30' },
    );
    await expect(accountApi.changePassword('x', 'y')).resolves.toMatchObject({
      ok: false,
      status: 429,
      retryAfterSeconds: 30,
    });
  });

  it('leaves the service with the password and reads the accepted answer', async () => {
    const accepted = { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-13T00:00:00.000Z' };
    answer(200, accepted);
    await expect(accountApi.deleteAccount('pw')).resolves.toEqual({ ok: true, data: accepted });

    answer(409, { success: false, code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION' });
    await expect(accountApi.deleteAccount('pw')).resolves.toEqual({
      ok: false,
      status: 409,
      code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION',
    });
  });
});

describe('reconsent API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads what is owed and records the versions shown, answering what is still owed', async () => {
    const fetchMock = answer(200, { pending: [] });
    await expect(reconsentApi.getPending()).resolves.toEqual({ ok: true, data: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/legal/consents/pending',
      expect.objectContaining({ method: 'GET' }),
    );

    const recordMock = answer(200, { pending: [] });
    await expect(reconsentApi.record(['terms_of_service-2027-01-15'])).resolves.toEqual({
      ok: true,
      data: [],
    });
    expect(recordMock).toHaveBeenCalledWith(
      '/api/legal/consents',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ documentVersionIds: ['terms_of_service-2027-01-15'] }),
      }),
    );

    answer(409, { success: false, code: 'LEGAL_CONSENT_STALE' });
    await expect(reconsentApi.record(['x'])).resolves.toEqual({
      ok: false,
      status: 409,
      code: 'LEGAL_CONSENT_STALE',
    });
  });
});
