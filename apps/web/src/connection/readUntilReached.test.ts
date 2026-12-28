import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readUntilReached } from './readUntilReached';

const page = new AbortController();
const read = (answer: { ok: false; status: number; code?: string; closedSeconds?: number }) =>
  vi.fn(() => Promise.resolve(answer)).mockName(answer.code ?? String(answer.status));

describe('readUntilReached', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    { ok: false, status: 503 },
    { ok: false, status: 502, code: 'AUTH_SESSION_UNAVAILABLE' },
    { ok: false, status: 503, code: 'BFF_UPSTREAM_NETWORK_ERROR' },
    { ok: false, status: 502, code: 'BFF_UPSTREAM_UNAVAILABLE' },
    { ok: false, status: 503, code: 'BFF_UPSTREAM_ABORTED' },
    { ok: false, status: 504, code: 'BFF_UPSTREAM_TIMEOUT' },
  ] as const)('reads again what nobody answered for the service: $status $code', async (answer) => {
    const unanswered = read(answer).mockResolvedValueOnce(answer);
    const onFailure = vi.fn();
    unanswered.mockResolvedValueOnce(answer).mockResolvedValue({ ok: false, status: 404 });
    const asked = readUntilReached(unanswered, { signal: page.signal, onFailure });
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(asked).resolves.toEqual({ ok: false, status: 404 });
    expect(onFailure).toHaveBeenCalledTimes(2);
  });

  it.each([
    { ok: false, status: 500 },
    { ok: false, status: 404, code: 'NOT_FOUND' },
    { ok: false, status: 429, code: 'RATE_LIMITED' },
    { ok: false, status: 503, code: 'SERVICE_REFUSED' },
    { ok: false, status: 503, code: 'BFF_UPSTREAM_UNAVAILABLE' },
  ] as const)('gives what the service refused: $status $code', async (answer) => {
    const refused = read(answer);
    await expect(readUntilReached(refused, { signal: page.signal })).resolves.toEqual(answer);
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('waits as long as the server before the BFF asked, and a minute at most', async () => {
    const closed = read({ ok: false, status: 503, closedSeconds: 40 });
    closed.mockResolvedValueOnce({ ok: false, status: 503, closedSeconds: 40 });
    closed.mockResolvedValueOnce({ ok: false, status: 503, closedSeconds: 3_600 });
    closed.mockResolvedValue({ ok: false, status: 404 });
    const asked = readUntilReached(closed, { signal: page.signal });
    await vi.advanceTimersByTimeAsync(39_999);
    expect(closed).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(closed).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(asked).resolves.toEqual({ ok: false, status: 404 });
  });
});
