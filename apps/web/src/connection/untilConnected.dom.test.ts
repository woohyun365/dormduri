import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askNow, NotConnected, onTrouble, troubleSince, untilConnected } from './untilConnected';

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const cut = () => Promise.reject(new TypeError('offline'));
let page = new AbortController();
const run = (attempt: () => Promise<unknown>) => {
  const asked = untilConnected(attempt, { signal: page.signal });
  asked.catch(() => undefined);
  return asked;
};
let visibility: DocumentVisibilityState = 'visible';
const look = (next: DocumentVisibilityState) => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('untilConnected', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    page = new AbortController();
    visibility = 'visible';
  });
  afterEach(() => {
    page.abort();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks again after waits that grow, until it is answered', async () => {
    const at: number[] = [];
    const start = Date.now();
    const attempt = vi.fn(() => {
      at.push((Date.now() - start) / 1_000);
      return at.length < 8 ? cut() : Promise.resolve('answer');
    });
    const asked = run(attempt);
    await pass(120_000);
    await expect(asked).resolves.toBe('answer');
    expect(at).toEqual([0, 1, 3, 7, 15, 30, 45, 60]);
    expect(troubleSince()).toBeNull();
  });

  it('spreads its waits, so that members do not come back together', async () => {
    vi.mocked(Math.random).mockReturnValue(0);
    const attempt = vi.fn(cut);
    void run(attempt);
    await pass(499);
    expect(attempt).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('asks at once when the browser is online again or the member asks', async () => {
    const attempt = vi.fn(cut);
    void run(attempt);
    await pass(3_500);
    expect(attempt).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new Event('online'));
    await pass(0);
    expect(attempt).toHaveBeenCalledTimes(4);
    const asked = askNow();
    await pass(0);
    await asked;
    expect(attempt).toHaveBeenCalledTimes(5);
    // The waits begin anew.
    await pass(1_000);
    expect(attempt).toHaveBeenCalledTimes(6);
  });

  it('waits as long as the service asked, and not even a press asks sooner when it limits', async () => {
    const down = vi.fn(() => Promise.reject(new NotConnected({ seconds: 20 })));
    void run(down);
    await pass(19_999);
    expect(down).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(down).toHaveBeenCalledTimes(2);
    page.abort();

    page = new AbortController();
    const limited = vi.fn(() => Promise.reject(new NotConnected({ seconds: 20, limited: true })));
    void run(limited);
    await pass(0);
    await askNow();
    window.dispatchEvent(new Event('online'));
    await pass(20_999);
    expect(limited).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(limited).toHaveBeenCalledTimes(2);
  });

  it('rests in a tab nobody looks at, and asks and counts anew as the member comes back', async () => {
    const attempt = vi.fn(cut);
    void run(attempt);
    await pass(0);
    look('hidden');
    await pass(600_000);
    expect(attempt).toHaveBeenCalledTimes(1);
    look('visible');
    expect(troubleSince()).toBe(Date.now());
    await pass(0);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('tells since when the member waits: from the first attempt on, answered or not', async () => {
    const told = vi.fn();
    const off = onTrouble(told);
    const first = Date.now();
    let fail = () => {};
    void run(() => new Promise((_, reject) => (fail = () => reject(new Error('cut')))));
    expect(troubleSince()).toBe(first);
    await pass(5_000);
    fail();
    await pass(2_000);
    void run(() => new Promise(() => undefined));
    expect(troubleSince()).toBe(first);
    page.abort();
    await pass(0);
    expect(troubleSince()).toBeNull();
    expect(told).toHaveBeenCalled();
    off();
  });

  it('wakes the others once one of them is answered again', async () => {
    let up = false;
    const other = vi.fn(() => (up ? Promise.resolve('b') : cut()));
    void run(other);
    await pass(15_000);
    expect(other).toHaveBeenCalledTimes(5);
    const first = run(() => (up ? Promise.resolve('a') : cut()));
    await pass(0);
    up = true;
    await pass(1_000);
    await expect(first).resolves.toBe('a');
    expect(other).toHaveBeenCalledTimes(6);
  });

  it('wakes nobody for an answer that came at the first attempt', async () => {
    const other = vi.fn(cut);
    void run(other);
    await pass(15_000);
    expect(other).toHaveBeenCalledTimes(5);
    await run(() => Promise.resolve('a'));
    await pass(1_000);
    expect(other).toHaveBeenCalledTimes(5);
  });

  it('ends at once when the page is left, and leaves no listener', async () => {
    const attempt = vi.fn(cut);
    const asked = run(attempt);
    await pass(0);
    page.abort();
    await expect(asked).rejects.toBe(page.signal.reason);
    window.dispatchEvent(new Event('online'));
    await pass(60_000);
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});
