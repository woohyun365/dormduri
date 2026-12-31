import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entrySignalActionSchema } from '@repo/product-metrics-contract';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const fetchMock = vi.fn<typeof fetch>();
const settled = (value: boolean) => Response.json({ settled: value });

/** The module holds what the document has sent, so each test opens a new document. */
async function openDocument(address = '/', { referrer = '', navigation = 'navigate' } = {}) {
  vi.resetModules();
  window.history.replaceState(null, '', address);
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { type: navigation },
  ] as unknown as PerformanceEntryList);
  return import('./entry-signal.client');
}

const sent = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
const sentActions = () => sent().map(({ action }) => action);
const answers = () => vi.advanceTimersByTimeAsync(0);

describe('entry signals of the browser', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2027-01-04T03:00:00Z') });
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => settled(true));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the name of the channel, never the address or the click id', async () => {
    const { sendEntrySignal } = await openDocument('/?gclid=click-value', {
      referrer: 'https://www.google.com/search?q=private-words',
    });
    sendEntrySignal('visited');
    await answers();

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/entry',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        // The browser adds the address of the page by itself, the click id with it, unless it is told not to.
        referrerPolicy: 'strict-origin',
      }),
    );
    expect(sent()).toEqual([
      { action: 'visited', entryPage: 'LANDING', channel: 'AD', linkId: null, reopened: false },
    ]);
    const request = JSON.stringify(fetchMock.mock.calls);
    for (const raw of ['click-value', 'private-words', 'google'])
      expect(request).not.toContain(raw);
  });

  it('says that the page was opened again, on a reload and on going back', async () => {
    for (const navigation of ['reload', 'back_forward']) {
      const { sendEntrySignal } = await openDocument('/', { navigation });
      sendEntrySignal('visited');
      await answers();
    }
    expect(sent().map(({ reopened }) => reopened)).toEqual([true, true]);
  });

  it('sends one signal at a time and each once a day', async () => {
    const { sendEntrySignal } = await openDocument('/signup');
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    sendEntrySignal('visited');
    sendEntrySignal('signup_opened');
    await answers();
    expect(sentActions()).toEqual(['visited']);

    answer(settled(true));
    await answers();
    sendEntrySignal('visited');
    sendEntrySignal('signup_opened');
    await answers();
    expect(sentActions()).toEqual(['visited', 'signup_opened']);
    expect(sent()[1]).toMatchObject({ entryPage: 'SIGNUP' });
  });

  it('sends a visit again on the next Korean day, without the address of the day before', async () => {
    const { sendEntrySignal } = await openDocument('/', { referrer: 'https://www.google.com/' });
    sendEntrySignal('visited');
    await answers();
    vi.setSystemTime(new Date('2027-01-04T14:59:59Z'));
    sendEntrySignal('visited');
    await answers();
    expect(sent()).toHaveLength(1);

    vi.setSystemTime(new Date('2027-01-04T15:00:00Z'));
    sendEntrySignal('visited');
    await answers();
    expect(sent().map(({ channel }) => channel)).toEqual(['SEARCH', 'UNKNOWN']);
  });

  it.each([
    ['was not counted', () => Promise.resolve(settled(false))],
    ['was refused', () => Promise.resolve(Response.json({}, { status: 503 }))],
    ['did not arrive', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['was no JSON', () => Promise.resolve(new Response('<html>'))],
  ])('sends a signal that %s once more with the next one, and never by itself', async (_, fail) => {
    const { sendEntrySignal } = await openDocument('/signup');
    fetchMock.mockImplementationOnce(fail);
    sendEntrySignal('visited');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sentActions()).toEqual(['visited']);

    sendEntrySignal('signup_opened');
    await answers();
    expect(sentActions()).toEqual(['visited', 'visited', 'signup_opened']);
  });

  it('lets a signal without an answer go after its limit, and goes on to the next', async () => {
    const { sendEntrySignal, ENTRY_SIGNAL_LIMIT_MS } = await openDocument('/signup');
    fetchMock.mockImplementationOnce(
      (_, init) =>
        new Promise((_resolve, reject) =>
          init!.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        ),
    );
    sendEntrySignal('visited');
    sendEntrySignal('signup_opened');
    await vi.advanceTimersByTimeAsync(ENTRY_SIGNAL_LIMIT_MS);

    expect(sentActions()).toEqual(['visited', 'signup_opened']);
  });

  it('cuts the signal on its way and sends no more once the signup goes out', async () => {
    const { sendEntrySignal, stopEntrySignals } = await openDocument('/signup');
    let signal: AbortSignal | null | undefined;
    fetchMock.mockImplementationOnce((_, init) => {
      signal = init?.signal;
      return new Promise((_resolve, reject) =>
        signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
      );
    });
    sendEntrySignal('visited');
    sendEntrySignal('school_email_verified');
    stopEntrySignals();
    await answers();
    sendEntrySignal('signup_opened');
    await answers();

    expect(signal?.aborted).toBe(true);
    expect(sentActions()).toEqual(['visited']);
  });

  it.each([
    ['keeps no cookies', 'cookieEnabled', false],
    ['is driven by a program', 'webdriver', true],
    ['is a known robot', 'userAgent', 'Mozilla/5.0 (compatible; Googlebot/2.1)'],
  ])('sends nothing from a browser that %s', async (_what, property, value) => {
    const { sendEntrySignal } = await openDocument('/');
    Object.defineProperty(navigator, property, { configurable: true, value });
    try {
      sendEntrySignal('visited');
      await answers();
    } finally {
      Reflect.deleteProperty(navigator, property);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws at the page', async () => {
    const { sendEntrySignal } = await openDocument('/');
    fetchMock.mockImplementation(() => {
      throw new TypeError('fetch refused');
    });
    expect(() => sendEntrySignal('visited')).not.toThrow();
    await answers();
  });

  // A screen built anew takes its signal along, or the count of that step ends without a word.
  it('has a place that sends each signal', () => {
    const src = path.join(process.cwd(), 'src');
    const code = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .map((file) => readFileSync(path.join(src, file), 'utf8'))
      .join('\n');
    const places = entrySignalActionSchema.options.filter((action) =>
      code.includes(`sendEntrySignal('${action}')`),
    );
    expect(places).toEqual(entrySignalActionSchema.options);
  });
});
