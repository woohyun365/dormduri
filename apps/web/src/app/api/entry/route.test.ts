import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest } from '@/test/bff-route';
import { POST } from './route';

const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';
const EDGE_IP = '203.0.113.10';
const COOKIE = 'entry-channel';
const TAGS = { source: 'poster', medium: 'print', campaign: 'dorm-2027' };

type Source = { channel: string; entryPage: string; linkId: string | null };
const visit = (over: object = {}) => ({
  action: 'visited',
  entryPage: 'LANDING',
  channel: 'UNKNOWN',
  linkId: null,
  reopened: false,
  ...over,
});
const tagged = (over: object = {}) => ({
  action: 'visited',
  entryPage: 'LANDING',
  tags: TAGS,
  reopened: false,
  ...over,
});

const fetchMock = vi.fn<typeof fetch>();
/** The service: it counts on the given Korean day and answers the source it counted under. */
function serviceCounts(day: string, source: Partial<Source> = {}) {
  fetchMock.mockImplementation(async (_, init) => {
    const {
      entryPage,
      channel = 'OTHER',
      linkId = null,
    } = JSON.parse(String(init!.body)) as Source;
    return Response.json({ counted: true, day, source: { entryPage, channel, linkId, ...source } });
  });
}
const serviceAnswers = (body: object, status = 200) =>
  fetchMock.mockImplementation(async () => Response.json(body, { status }));
const forwarded = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init!.body)) as Record<string, unknown>);

/** One browser: it keeps the cookie it is given and sends it back until it runs out. */
function browser(jar: { value?: string; expires?: Date } = {}) {
  const send = async (body: unknown, headers: Record<string, string> = {}) => {
    const cookies = [
      jar.value !== undefined && (!jar.expires || jar.expires > new Date())
        ? `${COOKIE}=${jar.value}`
        : null,
      headers.cookie,
    ].filter(Boolean);
    const response = await POST(
      createBffRequest('/api/entry', {
        method: 'POST',
        headers: { 'x-forwarded-for': EDGE_IP, ...headers, cookie: cookies.join('; ') },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
    const set = response.cookies.get(COOKIE);
    if (set) {
      jar.value = set.maxAge === 0 ? undefined : encodeURIComponent(set.value);
      jar.expires = set.expires === undefined ? undefined : new Date(set.expires);
    }
    return { status: response.status, body: (await response.json()) as unknown, set };
  };
  return { jar, send };
}
const at = (time: string) => vi.setSystemTime(new Date(`${time}+09:00`));

describe('entry signal BFF route', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2027-01-04T12:00:00');
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    serviceCounts('2027-01-04');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('what it keeps', () => {
    it('keeps the counted channel in a cookie that names nobody, until 0:00 seven days on', async () => {
      const { send } = browser();
      const { status, body, set } = await send(visit({ channel: 'SEARCH' }));

      expect([status, body]).toEqual([200, { settled: true }]);
      expect(set).toMatchObject({
        value: 'SEARCH.LANDING.-.2027-01-04.2027-01-04.visited',
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      });
      expect(new Date(set!.expires!).toISOString()).toBe('2027-01-10T15:00:00.000Z');
    });

    it('goes by the name the privacy policy gives it, over HTTPS alone, in production', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('WEB_APP_URL', 'https://web.example');
      vi.stubEnv('API_URL', 'http://api.example');
      const response = await POST(
        createBffRequest('/api/entry', { method: 'POST', body: JSON.stringify(visit()) }),
      );

      expect(response.cookies.get('__Host-entry-channel')).toMatchObject({ secure: true });
    });

    it('keeps nothing while the policy does not let it count, and drops what it had', async () => {
      serviceAnswers({ counted: false, reason: 'NOT_COUNTING' });
      const fresh = browser();
      expect(await fresh.send(visit({ channel: 'SEARCH' }))).toMatchObject({
        body: { settled: true },
        set: undefined,
      });

      const { jar, send } = browser({ value: 'SEARCH.LANDING.-.2027-01-03.2027-01-03.visited' });
      await send(visit());
      expect(jar.value).toBeUndefined();
    });

    it.each([
      ['could not count this one', () => serviceAnswers({ counted: false, reason: 'FAILED' })],
      ['has too many requests', () => serviceAnswers({ code: 'TOO_MANY_REQUESTS' }, 429)],
      ['does not know the address yet', () => serviceAnswers({ statusCode: 404 }, 404)],
      ['answers another shape', () => serviceAnswers({ counted: true })],
      ['is gone', () => fetchMock.mockRejectedValue(new TypeError('fetch failed'))],
    ])(
      'leaves the cookie as it is when the service %s, and the signal may come again',
      async (_, fail) => {
        const before = 'SEARCH.LANDING.-.2027-01-03.2027-01-03.visited';
        const { send } = browser({ value: before });
        fail();
        expect(await send(visit({ channel: 'SOCIAL' }))).toMatchObject({
          status: 200,
          body: { settled: false },
          set: undefined,
        });

        serviceCounts('2027-01-04');
        expect((await send(visit({ channel: 'SOCIAL' }))).set?.value).toBe(
          'SOCIAL.LANDING.-.2027-01-04.2027-01-04.visited',
        );
      },
    );

    it('does not wait long for a service that does not answer', async () => {
      vi.useRealTimers();
      fetchMock.mockImplementation(
        (_, init) =>
          new Promise((_resolve, reject) =>
            init!.signal!.addEventListener('abort', () =>
              reject(new DOMException('', 'AbortError')),
            ),
          ),
      );
      const startedAt = performance.now();
      const { body, set } = await browser().send(visit());

      expect([body, set]).toEqual([{ settled: false }, undefined]);
      expect(performance.now() - startedAt).toBeLessThan(3_000);
    });

    it.each([
      ['a value of another shape', 'SEARCH'],
      ['a channel outside the list', 'FRIEND.LANDING.-.2027-01-04.2027-01-04.visited'],
      ['a step outside the list', 'SEARCH.LANDING.-.2027-01-04.2027-01-04.signed_up'],
      ['a day that is none', 'SEARCH.LANDING.-.2027-13-04.2027-01-04.visited'],
      ['a day only an old way of reading takes', 'SEARCH.LANDING.-.0012-13-05.2027-01-04.visited'],
      ['a day to come', 'SEARCH.LANDING.-.2027-01-05.2027-01-05.visited'],
      ['a count before the channel', 'SEARCH.LANDING.-.2027-01-04.2027-01-03.visited'],
      ['a channel seven days old', 'SEARCH.LANDING.-.2026-12-28.2027-01-04.visited'],
    ])('takes a cookie with %s for none', async (_what, value) => {
      const { send } = browser({ value });
      await send(visit());

      expect(forwarded()).toEqual([
        { action: 'visited', entryPage: 'LANDING', channel: 'UNKNOWN', linkId: null },
      ]);
    });
  });

  describe('which channel counts', () => {
    it('does not let an unknown channel replace the one before, and lets a named one', async () => {
      const { jar, send } = browser();
      await send(visit({ channel: 'SEARCH' }));
      at('2027-01-05T12:00:00');
      serviceCounts('2027-01-05');
      await send(visit({ entryPage: 'LOGIN' }));
      expect(forwarded()[1]).toEqual({
        action: 'visited',
        entryPage: 'LANDING',
        channel: 'SEARCH',
        linkId: null,
      });
      expect(jar.value).toBe('SEARCH.LANDING.-.2027-01-04.2027-01-05.visited');

      at('2027-01-06T12:00:00');
      serviceCounts('2027-01-06');
      await send(visit({ entryPage: 'NOTICE', channel: 'SOCIAL' }));
      expect(jar.value).toBe('SOCIAL.NOTICE.-.2027-01-06.2027-01-06.visited');
    });

    it('lets a channel go seven days after it was decided, however often the visitor comes', async () => {
      const { send } = browser();
      await send(visit({ channel: 'SEARCH' }));
      for (const day of ['05', '06', '07', '08', '09', '10', '11']) {
        at(`2027-01-${day}T00:00:00`);
        serviceCounts(`2027-01-${day}`);
        await send(visit());
      }
      expect(forwarded().map(({ channel }) => channel)).toEqual([
        ...Array.from({ length: 7 }, () => 'SEARCH'),
        'UNKNOWN',
      ]);
    });

    it('replaces the channel on a day already counted without counting again', async () => {
      const { jar, send } = browser();
      await send(visit());
      await send(visit({ channel: 'SOCIAL', entryPage: 'NOTICE' }));

      expect(forwarded()).toHaveLength(1);
      expect(jar.value).toBe('SOCIAL.NOTICE.-.2027-01-04.2027-01-04.visited');
    });

    it('takes a page opened again for no new arrival, unless no channel is known', async () => {
      const { jar, send } = browser();
      await send(visit({ channel: 'SEARCH' }));
      await send(visit({ channel: 'SOCIAL', reopened: true }));
      expect(jar.value).toMatch(/^SEARCH/);

      const unknown = browser();
      await unknown.send(visit());
      await unknown.send(visit({ channel: 'SOCIAL', reopened: true }));
      expect(unknown.jar.value).toMatch(/^SOCIAL/);
    });

    it('keeps the registered link the service found, and what it found for the steps after', async () => {
      const { jar, send } = browser();
      serviceCounts('2027-01-04', { channel: 'PRINT', linkId: LINK_ID });
      await send(tagged());
      expect(forwarded()[0]).toEqual({ action: 'visited', entryPage: 'LANDING', tags: TAGS });
      expect(jar.value).toBe(`PRINT.LANDING.${LINK_ID}.2027-01-04.2027-01-04.visited`);

      await send(visit({ action: 'signup_opened', entryPage: 'SIGNUP' }));
      expect(forwarded()[1]).toEqual({
        action: 'signup_opened',
        entryPage: 'LANDING',
        channel: 'PRINT',
        linkId: LINK_ID,
      });
    });

    it('has the service look a link up with the next step, when the visit of the day is counted', async () => {
      const { jar, send } = browser();
      await send(visit());
      expect((await send(tagged())).set).toBeUndefined();
      expect(forwarded()).toHaveLength(1);

      serviceCounts('2027-01-04', { channel: 'PRINT', linkId: LINK_ID });
      await send(tagged({ action: 'signup_opened' }));
      expect(forwarded()[1]).toEqual({ action: 'signup_opened', entryPage: 'LANDING', tags: TAGS });
      expect(jar.value).toBe(
        `PRINT.LANDING.${LINK_ID}.2027-01-04.2027-01-04.visited~signup_opened`,
      );
    });
  });

  describe('how often it counts', () => {
    it('counts each step once a Korean day', async () => {
      const { send } = browser();
      for (let time = 0; time < 2; time += 1) {
        for (const action of ['visited', 'signup_opened', 'school_email_verified']) {
          expect((await send(visit({ action, reopened: time > 0 }))).body).toEqual({
            settled: true,
          });
        }
      }
      expect(forwarded().map(({ action }) => action)).toEqual([
        'visited',
        'signup_opened',
        'school_email_verified',
      ]);

      at('2027-01-05T00:00:00');
      serviceCounts('2027-01-05');
      await send(visit());
      expect(forwarded()).toHaveLength(4);
    });

    it.each(['auth-token', 'auth-renewal-token'])(
      'does not count a browser with a login (%s)',
      async (name) => {
        const { send } = browser();
        expect(await send(visit(), { cookie: `${name}=token` })).toMatchObject({
          body: { settled: true },
          set: undefined,
        });
        expect(fetchMock).not.toHaveBeenCalled();
      },
    );
  });

  describe('what it passes on', () => {
    it('sends the closed names and the one address the edge wrote, and nothing of the visitor', async () => {
      const logged: string[] = [];
      vi.stubEnv('WEB_BFF_OPERATIONAL_LOGGING_ENABLED', '1');
      vi.stubEnv('WEB_BFF_SUCCESS_SAMPLE_RATE', '1');
      for (const method of ['debug', 'info', 'log', 'warn', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          logged.push(args.map(String).join(' '));
        });
      }
      const secret = { cookie: 'other=private-cookie', authorization: 'Bearer private-token' };
      await browser().send(tagged(), {
        ...secret,
        referer: 'http://localhost:3000/?utm_source=poster',
        'x-real-ip': '198.51.100.77',
      });
      fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
      await browser().send(tagged(), secret);

      const [url, init] = fetchMock.mock.calls[0]!;
      expect([url, init!.method]).toEqual(['http://localhost:4000/api/entry/signals', 'POST']);
      const headers = init!.headers as Record<string, string>;
      expect(headers['x-forwarded-for']).toBe(EDGE_IP);
      expect(JSON.stringify(headers)).not.toMatch(/private|utm_|198\.51|cookie|authorization/i);
      expect(logged.join('\n')).toContain('entry.signal.count');
      expect(logged.join('\n')).not.toMatch(/private|poster|dorm-2027|203\.0\.113/);
    });

    it.each([
      ['a step the browser may not report', visit({ action: 'signed_up' })],
      ['a channel outside the list', visit({ channel: 'FRIEND' })],
      ['an address', visit({ referrer: 'https://www.google.com/' })],
      ['a tag outside the rule', tagged({ tags: { ...TAGS, source: 'Some One' } })],
      ['no word on the opening', { ...visit(), reopened: undefined }],
      ['no JSON', 'visited'],
      ['no object', 'null'],
    ])('refuses %s and sends nothing', async (_what, body) => {
      expect(await browser().send(body)).toMatchObject({ status: 400, set: undefined });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses another site before it looks at a cookie', async () => {
      const { status } = await browser().send(visit(), { origin: 'https://evil.example' });
      expect(status).toBe(403);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
