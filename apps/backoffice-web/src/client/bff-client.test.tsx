import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_ACTIVITY_HEADER } from '@/bff/session-activity';
import { postBff, readBff, SESSION_ACTIVITY_EVENT, SESSION_CLOSED_EVENT } from './bff-client';

const fetchMock = vi.fn<typeof fetch>();
const activity = vi.fn();
const closed = vi.fn();

function answer(status: number, body: unknown, reachedApi: boolean) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(reachedApi ? { [SESSION_ACTIVITY_HEADER]: '1' } : {}),
    },
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  window.addEventListener(SESSION_ACTIVITY_EVENT, activity);
  window.addEventListener(SESSION_CLOSED_EVENT, closed);
});

afterEach(() => {
  window.removeEventListener(SESSION_ACTIVITY_EVENT, activity);
  window.removeEventListener(SESSION_CLOSED_EVENT, closed);
  fetchMock.mockReset();
  activity.mockReset();
  closed.mockReset();
});

describe('postBff', () => {
  it('refuses a body past the BFF limit without sending it', async () => {
    // Three bytes per Hangul syllable: 30,000 of them are about 88 KiB, past the 64 KiB the BFF reads.
    fetchMock.mockResolvedValue(answer(200, {}, false));
    const result = await postBff('/api/legal/drafts', { text: '가'.repeat(30_000) });
    expect(result).toEqual({ ok: false, status: 0, code: 'body_too_large' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a success the API answered', answer(200, { ok: true }, true), 1],
    [
      'a permission refusal the API answered',
      answer(403, { error: { code: 'permission_denied' } }, true),
      1,
    ],
    [
      'a body the BFF refused before the API',
      answer(400, { error: { code: 'invalid_request' } }, false),
      0,
    ],
    [
      'an API the BFF could not reach',
      answer(503, { error: { code: 'upstream_unavailable' } }, false),
      0,
    ],
    ['an ended session', answer(401, { error: { code: 'session_expired' } }, false), 0],
  ])('restarts the idle countdown only for %s', async (_name, response, events) => {
    fetchMock.mockResolvedValueOnce(response);
    await postBff('/api/access/requests');
    expect(activity).toHaveBeenCalledTimes(events);
  });

  it('reads the error code and keeps a generic one for a body it cannot read', async () => {
    fetchMock.mockResolvedValueOnce(answer(403, { error: { code: 'permission_denied' } }, true));
    expect(await postBff('/api/access/requests')).toEqual({
      ok: false,
      status: 403,
      code: 'permission_denied',
    });
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    expect(await postBff('/api/access/requests')).toEqual({
      ok: false,
      status: 502,
      code: 'internal_error',
    });
  });

  it('says the connection was lost when a success breaks off, and not that when it cannot be read', async () => {
    const brokenOff = new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"ticket":'));
        stream.error(new TypeError('network error'));
      },
    });
    fetchMock.mockResolvedValueOnce(new Response(brokenOff, { status: 200 }));
    expect(await postBff('/api/access/requests')).toEqual({
      ok: false,
      status: 0,
      code: 'network_error',
    });
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    expect(await postBff('/api/access/requests')).toEqual({
      ok: false,
      status: 200,
      code: 'upstream_invalid',
    });
  });

  it('announces a closed session when the BFF answers 401 session_required', async () => {
    fetchMock.mockResolvedValueOnce(answer(401, { error: { code: 'session_required' } }, false));
    expect(await postBff('/api/auth/passkeys/options')).toEqual({
      ok: false,
      status: 401,
      code: 'session_required',
    });
    expect(closed).toHaveBeenCalledTimes(1);

    fetchMock
      .mockResolvedValueOnce(answer(401, { error: { code: 'session_expired' } }, false))
      .mockResolvedValueOnce(answer(403, { error: { code: 'permission_denied' } }, true))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await postBff('/api/access/requests');
    await postBff('/api/access/requests');
    expect(await postBff('/api/access/requests')).toEqual({
      ok: false,
      status: 0,
      code: 'network_error',
    });
    expect(closed).toHaveBeenCalledTimes(1);
  });
});

describe('readBff', () => {
  it('gives up a read that is never answered, which postBff does not', async () => {
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    fetchMock.mockImplementation(
      (_path, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error));
        }),
    );
    const read = readBff('/api/access/requests');
    timer.abort(new DOMException('timed out', 'TimeoutError'));
    expect(await read).toEqual({ ok: false, status: 0, code: 'network_error' });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(15_000);

    void postBff('/api/access/requests');
    expect(fetchMock.mock.lastCall![1]?.signal).toBeUndefined();
    timeout.mockRestore();
  });
});
