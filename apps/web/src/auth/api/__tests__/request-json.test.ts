import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_CALL_LIMIT_MS, requestJson } from '../request-json';

/** The browser's fetch when nobody answers: it ends only when it is cut. */
const silent = (_path: string, { signal }: RequestInit) =>
  new Promise<Response>((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason as Error));
  });

describe('requestJson', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(silent));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ends a read that nobody answers after its limit', async () => {
    const ended = vi.fn();
    requestJson('/api/x', { method: 'GET' }).catch(ended);
    await vi.advanceTimersByTimeAsync(BROWSER_CALL_LIMIT_MS - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ name: 'TimeoutError' }));
  });

  it('never ends a call that changes something by itself: the service may have carried it out', async () => {
    const ended = vi.fn();
    requestJson('/api/x', { method: 'POST' }).then(ended, ended);
    await vi.advanceTimersByTimeAsync(10 * BROWSER_CALL_LIMIT_MS);
    expect(ended).not.toHaveBeenCalled();
  });

  it('ends at once with the page that asked', async () => {
    const page = new AbortController();
    const asked = requestJson('/api/x', { method: 'GET', signal: page.signal });
    page.abort();
    await expect(asked).rejects.toBe(page.signal.reason);
  });

  it('tells an answer lost on its way from one that is no JSON', async () => {
    const lost = new Response(
      new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) }),
    );
    vi.mocked(fetch).mockResolvedValueOnce(lost);
    await expect(requestJson('/api/x', { method: 'GET' })).rejects.toThrow('network error');
    vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    await expect(requestJson('/api/x', { method: 'GET' })).resolves.toMatchObject({
      status: 502,
      data: { code: 'BFF_RESPONSE_INVALID' },
    });
  });
});
