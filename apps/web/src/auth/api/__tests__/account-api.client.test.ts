import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi, reconsentApi } from '..';

type Reply = { status: number; body: unknown } | { status: number; text: string };

// Answers each path's calls in turn, so a call, the session check after its 401 and the call again read as a sequence.
function replies(byPath: Record<string, Reply[]>) {
  const fetchMock = vi.fn(async (path: string) => {
    const reply = byPath[path]?.shift();
    if (!reply) throw new Error(`no reply left for ${path}`);
    return 'text' in reply
      ? new Response(reply.text, { status: reply.status, headers: { 'Content-Type': 'text/html' } })
      : new Response(JSON.stringify(reply.body), {
          status: reply.status,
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

  it('ends every other device and reads how many ended, refusing an answer that is not the contract', async () => {
    const fetchMock = answer(200, { success: true, revokedCount: 2 });
    await expect(accountApi.revokeOtherSessions()).resolves.toEqual({
      ok: true,
      data: { revokedCount: 2 },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/sessions/revoke-others',
      expect.objectContaining({ method: 'POST' }),
    );

    answer(200, { success: true, revokedCount: 0 });
    await expect(accountApi.revokeOtherSessions()).resolves.toEqual({
      ok: true,
      data: { revokedCount: 0 },
    });

    answer(200, { success: true });
    await expect(accountApi.revokeOtherSessions()).resolves.toEqual({
      ok: false,
      status: 502,
      code: 'BFF_RESPONSE_INVALID',
    });

    answer(403, { success: false, code: 'AUTH_RECONSENT_REQUIRED', error: '재동의 필요' });
    await expect(accountApi.revokeOtherSessions()).resolves.toEqual({
      ok: false,
      status: 403,
      code: 'AUTH_RECONSENT_REQUIRED',
    });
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

  it('sends the reason for leaving only when the member chose one', async () => {
    const accepted = { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-28T00:00:00.000Z' };
    const fetchMock = vi.fn(async () => Response.json(accepted));
    vi.stubGlobal('fetch', fetchMock);
    await accountApi.deleteAccount('pw');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/delete-account',
      expect.objectContaining({ body: JSON.stringify({ password: 'pw' }) }),
    );

    await accountApi.deleteAccount('pw', 'RARELY_USED');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/delete-account',
      expect.objectContaining({ body: JSON.stringify({ password: 'pw', reason: 'RARELY_USED' }) }),
    );
  });

  it('sends what the member wrote with the reason', async () => {
    const accepted = { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-28T00:00:00.000Z' };
    const fetchMock = vi.fn(async () => Response.json(accepted));
    vi.stubGlobal('fetch', fetchMock);
    await accountApi.deleteAccount('pw', 'OTHER', '직접 쓴 글');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/delete-account',
      expect.objectContaining({
        body: JSON.stringify({ password: 'pw', reason: 'OTHER', note: '직접 쓴 글' }),
      }),
    );
  });

  it('reads whether a note is taken, and only from the contract', async () => {
    answer(200, { takesNote: true });
    await expect(accountApi.readDeletionForm()).resolves.toEqual({
      ok: true,
      data: { takesNote: true },
    });

    answer(200, { takesNote: 'yes' });
    await expect(accountApi.readDeletionForm()).resolves.toMatchObject({ ok: false });
  });

  it('marks an accepted deletion it cannot read apart from a refusal whose body is not JSON', async () => {
    answer(200, { state: 'unknown' });
    await expect(accountApi.deleteAccount('pw')).resolves.toEqual({
      ok: false,
      status: 502,
      code: 'BFF_ACCEPTED_ANSWER_INVALID',
    });

    replies({ '/api/auth/delete-account': [{ status: 502, text: '<html>Bad Gateway</html>' }] });
    await expect(accountApi.deleteAccount('pw')).resolves.toEqual({
      ok: false,
      status: 502,
      code: 'BFF_RESPONSE_INVALID',
    });
  });
});

// A 401 may only mean the 15-minute access cookie expired: the session check renews it (AU-R16, AU-R76).
describe('signed-in calls after a 401', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks the session check once and makes the call again when it renewed the session', async () => {
    const fetchMock = replies({
      '/api/auth/sessions': [
        { status: 401, body: { success: false, code: 'UNAUTHENTICATED' } },
        { status: 200, body: { sessions: [device] } },
      ],
      '/api/auth/session/resolve': [{ status: 200, body: signedIn }],
    });

    await expect(accountApi.listSessions()).resolves.toEqual({ ok: true, data: [device] });
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/sessions',
      '/api/auth/session/resolve',
      '/api/auth/sessions',
    ]);
  });

  it('keeps the 401 when the session check says signed out, and when the call is refused again', async () => {
    replies({
      '/api/auth/delete-account': [{ status: 401, body: { success: false } }],
      '/api/auth/session/resolve': [{ status: 200, body: { status: 'unauthenticated' } }],
    });
    await expect(accountApi.deleteAccount('pw')).resolves.toEqual({ ok: false, status: 401 });

    const fetchMock = replies({
      '/api/auth/sessions/other': [
        { status: 401, body: { success: false } },
        { status: 401, body: { success: false } },
      ],
      '/api/auth/session/resolve': [{ status: 200, body: signedIn }],
    });
    await expect(accountApi.revokeSession('other')).resolves.toEqual({ ok: false, status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('says the request failed, never signed out, when the session check cannot answer', async () => {
    replies({
      '/api/auth/change-password': [{ status: 401, body: { success: false } }],
      '/api/auth/session/resolve': [
        { status: 200, body: { status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' } },
      ],
    });
    await expect(accountApi.changePassword('x', 'y')).resolves.toEqual({
      ok: false,
      status: 502,
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
  });

  it('reads once the session check answers, when it could not at first', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = replies({
        '/api/legal/consents/pending': [
          { status: 401, body: { success: false } },
          { status: 200, body: { pending: [] } },
        ],
        '/api/auth/session/resolve': [
          { status: 200, body: { status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' } },
          { status: 200, body: signedIn },
        ],
      });
      const pending = reconsentApi.getPending();
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(pending).resolves.toEqual({ ok: true, data: [] });
      expect(fetchMock).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks the session check for nothing but a 401', async () => {
    const fetchMock = replies({
      '/api/legal/consents': [
        { status: 403, body: { success: false, code: 'AUTH_RECONSENT_REQUIRED' } },
      ],
    });
    await expect(reconsentApi.record(['terms_of_service-2027-01-15'])).resolves.toEqual({
      ok: false,
      status: 403,
      code: 'AUTH_RECONSENT_REQUIRED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
