import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bundle,
  closedRecord,
  later,
  notice,
  noticeText,
  signedOut,
  stubNotices,
} from '../test-support/noticeBff';
import { closedOnDevice, closeOnDevice, setAsideForToday, setAsideToday } from './deviceMemory';
import { createShownNotices, forgetPageMemory } from './shownNotices';

const start = new Date('2026-12-22T00:00:00.000Z');
const settle = () => vi.advanceTimersByTimeAsync(0);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const isoIn = (ms: number) => new Date(Date.now() + ms).toISOString();
const headerIn = (ms: number) => new Date(Date.now() + ms).toUTCString();

type Options = Parameters<typeof createShownNotices>[0];
const running: ReturnType<typeof createShownNotices>[] = [];

/** One stay on the pages of a layout, or on the arrival screen (`opensWindow`). */
async function stay(options: Options) {
  const notices = createShownNotices(options);
  running.push(notices);
  notices.start();
  notices.visit();
  await settle();
  return notices;
}
type Notices = Awaited<ReturnType<typeof stay>>;
const band = (notices: Notices) => notices.shown().band.map(({ id }) => id);
const windowOf = (notices: Notices) => notices.shown().window.map(({ id }) => id);
const textsOf = (notices: Notices) => notices.shown().window.map(({ body }) => body);

const member = { member: true };
const arrival = { member: true, opensWindow: true };
const visitor = { member: false };
const critical = (id: string) => notice(id, { severity: 'CRITICAL' });

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  localStorage.clear();
  forgetPageMemory();
});
afterEach(() => {
  for (const notices of running.splice(0)) notices.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('choosing the band', () => {
  it('leaves out what the member closed, and asks for the record only for a notice it has not compared', async () => {
    const bff = stubNotices({
      banner: [
        bundle([notice('a'), notice('b')]),
        bundle([notice('b')]),
        bundle([notice('b'), notice('c')]),
      ],
      closed: [closedRecord('a')],
    });
    const notices = await stay(member);
    expect(band(notices)).toEqual(['b']);
    expect(bff.records()).toBe(1);

    notices.visit();
    await settle();
    expect(bff.records()).toBe(1);

    notices.visit();
    await settle();
    expect(band(notices)).toEqual(['b', 'c']);
    expect(bff.records()).toBe(2);
    expect(bff.banners()).toBe(3);
  });

  it('reads no record while there is no pressing notice', async () => {
    const bff = stubNotices({});
    await stay(arrival);
    expect(bff.records()).toBe(0);
  });

  it('has no band once the member closed all twenty (Owner NC5-Q1)', async () => {
    const twenty = Array.from({ length: 20 }, (_, index) => notice(`n${index}`));
    stubNotices({
      banner: [bundle(twenty)],
      closed: [closedRecord(...twenty.map(({ id }) => id))],
    });
    expect(band(await stay(member))).toEqual([]);
  });

  it('goes by the device for someone not logged in, and by the record alone for a member', async () => {
    closeOnDevice('a');
    const bff = stubNotices({ banner: [bundle([notice('a'), notice('b')])] });
    expect(band(await stay(visitor))).toEqual(['b']);
    expect(bff.records()).toBe(0);
    expect(band(await stay(member))).toEqual(['a', 'b']);
  });

  it('opens no window for someone not logged in, nor on a page that has none', async () => {
    stubNotices({ banner: [bundle([critical('a')])] });
    expect(windowOf(await stay({ ...visitor, opensWindow: true }))).toEqual([]);
    expect(windowOf(await stay(member))).toEqual([]);
  });

  it("drops the visitor's closed ids that are no longer shown, but not when the bundle is full", async () => {
    closeOnDevice('gone');
    const twenty = Array.from({ length: 20 }, (_, index) => notice(`n${index}`));
    stubNotices({ banner: [bundle(twenty), bundle([notice('a')])] });
    const notices = await stay(visitor);
    expect([...closedOnDevice()]).toEqual(['gone']);
    notices.visit();
    await settle();
    expect([...closedOnDevice()]).toEqual([]);
  });
});

describe('closing', () => {
  it("saves a member's close and keeps the notice away whatever the answer", async () => {
    for (const close of [
      { status: 204 },
      { status: 500, body: {} },
      { status: 404, body: {} },
      'offline' as const,
    ]) {
      const bff = stubNotices({ banner: [bundle([notice('a'), notice('b')])], close: [close] });
      const notices = await stay(member);
      notices.close('a');
      expect(band(notices)).toEqual(['b']);
      await settle();
      expect(band(notices)).toEqual(['b']);
      expect(bff.closes()).toEqual([{ noticeId: 'a' }]);
      expect(closedOnDevice().size).toBe(0);
    }
  });

  it('keeps a closed notice away on the next layout once its withdrawal left the record', async () => {
    const recorded = async () => (await stay(member)).stop();
    const closedNow = async () => {
      const notices = await stay(member);
      notices.close('a');
      notices.stop();
    };
    for (const [closed, leave] of [
      [closedRecord('a'), recorded],
      [closedRecord(), closedNow],
    ] as const) {
      forgetPageMemory();
      stubNotices({
        banner: [bundle([notice('a'), notice('b')]), 'offline'],
        closed: [closed, closedRecord()],
      });
      await leave();
      expect(band(await stay(member))).toEqual(['b']);
    }
  });

  it("remembers a visitor's close on the device only", async () => {
    const bff = stubNotices({ banner: [bundle([notice('a')])] });
    const notices = await stay(visitor);
    notices.close('a');
    expect(band(notices)).toEqual([]);
    expect(bff.closes()).toEqual([]);
    expect([...closedOnDevice()]).toEqual(['a']);
  });

  it('remembers it for the visit on a device that keeps nothing', async () => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, clear: () => undefined });
    stubNotices({ banner: [bundle([notice('a')])] });
    const notices = await stay(visitor);
    notices.close('a');
    notices.visit();
    await settle();
    expect(band(notices)).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('the window', () => {
  it('opens with the critical notices neither closed for good nor set aside today', async () => {
    setAsideForToday(['b'], start);
    stubNotices({
      banner: [bundle([critical('a'), critical('b'), critical('c'), notice('d')])],
      closed: [closedRecord('c')],
    });
    const notices = await stay(arrival);
    expect(windowOf(notices)).toEqual(['a']);
    expect(band(notices)).toEqual(['a', 'b', 'd']);
  });

  it('opens on the same day for a new critical notice, without the one set aside', async () => {
    stubNotices({ banner: [bundle([critical('a')]), bundle([critical('new'), critical('a')])] });
    const first = await stay(arrival);
    first.setAsideToday(['a']);
    expect(windowOf(first)).toEqual([]);
    expect(band(first)).toEqual(['a']);
    expect(windowOf(await stay(arrival))).toEqual(['new']);
  });

  it('leaves the day memory alone when it is only dismissed', async () => {
    stubNotices({ banner: [bundle([critical('a')])] });
    const first = await stay(arrival);
    first.dismissWindow();
    expect(windowOf(first)).toEqual([]);
    expect(setAsideToday(start).size).toBe(0);
    first.visit();
    await settle();
    expect(windowOf(first)).toEqual([]);
    expect(windowOf(await stay(arrival))).toEqual(['a']);
  });

  it('notes only the opened notice and leaves the window for the page change to end', async () => {
    stubNotices({ banner: [bundle([critical('a'), critical('b')])] });
    const first = await stay(arrival);
    first.openedFromWindow('a');
    expect(windowOf(first)).toEqual(['a', 'b']);
    expect(windowOf(await stay(arrival))).toEqual(['b']);
  });

  it('keeps the open window while the band changes', async () => {
    stubNotices({ banner: [bundle([critical('a'), critical('b')])] });
    const notices = await stay(arrival);
    notices.close('a');
    expect(windowOf(notices)).toEqual(['a', 'b']);
    expect(band(notices)).toEqual(['b']);
  });
});

describe("the window's texts", () => {
  const two = bundle([critical('a'), critical('b')]);

  it('are all read before it opens, once, and only for the notices it holds', async () => {
    setAsideForToday(['c'], start);
    const late = later<ReturnType<typeof noticeText>>();
    const bff = stubNotices({
      banner: [bundle([critical('a'), critical('b'), critical('c'), notice('d')])],
      texts: { b: [late.promise] },
    });
    const notices = await stay(arrival);
    await pass(1_999);
    expect(band(notices)).toEqual(['a', 'b', 'c', 'd']);
    expect(windowOf(notices)).toEqual([]);
    notices.visit();
    await settle();
    late.answer(noticeText('b'));
    await settle();
    expect(windowOf(notices)).toEqual(['a', 'b']);
    expect(textsOf(notices)).toEqual(['공지 a 본문', '공지 b 본문']);
    expect(bff.texts()).toEqual(['a', 'b']);
  });

  it('are waited for two seconds: a late one is left to the summary', async () => {
    const never = new Promise<never>(() => undefined);
    const bff = stubNotices({ banner: [two], texts: { b: [never] } });
    const notices = await stay(arrival);
    await pass(2_000);
    expect(windowOf(notices)).toEqual(['a', 'b']);
    expect(textsOf(notices)).toEqual(['공지 a 본문', null]);
    expect(bff.signalOf('text')?.aborted).toBe(true);
  });

  it.each(['offline' as const, { status: 500, body: {} }, { status: 429, body: {} }])(
    'leave the summary when they cannot be read (%s)',
    async (failure) => {
      stubNotices({ banner: [two], texts: { a: [failure] } });
      const notices = await stay(arrival);
      expect(windowOf(notices)).toEqual(['a', 'b']);
      expect(textsOf(notices)).toEqual([null, '공지 b 본문']);
    },
  );

  it('take a notice taken down meanwhile out of the window', async () => {
    const gone = { status: 404, body: { code: 'GLOBAL_NOTICE_NOT_FOUND' } };
    stubNotices({ banner: [two], texts: { a: [gone] } });
    expect(windowOf(await stay(arrival))).toEqual(['b']);
    stubNotices({ banner: [two], texts: { a: [gone], b: [gone] } });
    expect(windowOf(await stay(arrival))).toEqual([]);
  });

  it('take a notice closed in the band meanwhile out of the window', async () => {
    const late = later<ReturnType<typeof noticeText>>();
    stubNotices({ banner: [two], texts: { a: [late.promise] } });
    const notices = await stay(arrival);
    notices.close('a');
    late.answer(noticeText('a'));
    await settle();
    expect(windowOf(notices)).toEqual(['b']);
  });

  it('are cut when the page goes, and when the session ended', async () => {
    const never = new Promise<never>(() => undefined);
    const leaving = stubNotices({ banner: [two], texts: { b: [never] } });
    const first = await stay(arrival);
    first.stop();
    expect(leaving.signalOf('text')?.aborted).toBe(true);
    await pass(2_000);
    expect(windowOf(first)).toEqual([]);

    const ending = stubNotices({ banner: [two], texts: { b: [never] }, close: [signedOut] });
    const second = await stay(arrival);
    second.close('a');
    await settle();
    expect(ending.signalOf('text')?.aborted).toBe(true);
    await pass(2_000);
    expect(windowOf(second)).toEqual([]);
  });
});

describe('while the reads run and when they fail', () => {
  it("shows no band and no window until the member's record answers", async () => {
    const record = later<ReturnType<typeof closedRecord>>();
    stubNotices({ banner: [bundle([critical('a'), critical('b')])], closed: [record.promise] });
    const notices = await stay(arrival);
    await pass(1_999);
    expect(band(notices)).toEqual([]);
    expect(windowOf(notices)).toEqual([]);
    record.answer(closedRecord('a'));
    await settle();
    expect(band(notices)).toEqual(['b']);
    expect(windowOf(notices)).toEqual(['b']);
  });

  it('shows the band after two seconds and takes the late record then', async () => {
    const record = later<ReturnType<typeof closedRecord>>();
    stubNotices({ banner: [bundle([critical('a'), critical('b')])], closed: [record.promise] });
    const notices = await stay(arrival);
    await pass(2_000);
    expect(band(notices)).toEqual(['a', 'b']);
    expect(windowOf(notices)).toEqual([]);
    record.answer(closedRecord('a'));
    await settle();
    expect(band(notices)).toEqual(['b']);
    expect(windowOf(notices)).toEqual(['b']);
  });

  it.each(['offline' as const, { status: 500, body: {} }])(
    'shows the band without a window when the record cannot be read (%s), and asks again on the next page',
    async (failure) => {
      const bff = stubNotices({
        banner: [bundle([critical('a')])],
        closed: [failure, closedRecord('a')],
      });
      const notices = await stay(arrival);
      expect(band(notices)).toEqual(['a']);
      expect(windowOf(notices)).toEqual([]);
      notices.visit();
      await settle();
      expect(bff.records()).toBe(2);
      expect(band(notices)).toEqual([]);
    },
  );

  it('shows nothing without a bundle, and keeps the last one when a later read fails', async () => {
    stubNotices({ banner: [{ status: 503, body: {} }, bundle([critical('a')]), 'offline'] });
    const notices = await stay(arrival);
    expect(notices.shown()).toEqual({ band: [], window: [] });
    notices.visit();
    await settle();
    expect(band(notices)).toEqual(['a']);
    notices.visit();
    await settle();
    expect(band(notices)).toEqual(['a']);
  });

  it('opens no window from the bundle of an earlier page when this one cannot be read', async () => {
    stubNotices({ banner: [bundle([critical('a')]), 'offline'] });
    await stay(member);
    const notices = await stay(arrival);
    expect(band(notices)).toEqual(['a']);
    expect(windowOf(notices)).toEqual([]);
  });

  it('keeps the bundle on the page while it is read again', async () => {
    const again = later<ReturnType<typeof bundle>>();
    stubNotices({ banner: [bundle([notice('a')]), again.promise] });
    const notices = await stay(visitor);
    notices.visit();
    await settle();
    expect(band(notices)).toEqual(['a']);
    again.answer(bundle([notice('b')]));
    await settle();
    expect(band(notices)).toEqual(['b']);
  });
});

describe('who the visitor is', () => {
  it('reads the record of a member who logged in after a visit without a login', async () => {
    const bff = stubNotices({ banner: [bundle([notice('a')])], closed: [closedRecord('a')] });
    const before = await stay(visitor);
    expect(band(before)).toEqual(['a']);
    before.stop();
    expect(band(await stay(member))).toEqual([]);
    expect(bff.records()).toBe(1);
  });

  it('keeps nothing of a member whose session ended for the next one', async () => {
    closeOnDevice('b');
    const bff = stubNotices({
      banner: [bundle([notice('a'), notice('b')]), bundle([notice('a'), notice('b'), notice('c')])],
      closed: [closedRecord('a'), signedOut, closedRecord('b')],
    });
    const first = await stay(member);
    expect(band(first)).toEqual(['b']);
    first.visit();
    await settle();
    // Signed out now: the device's memory counts, the member's record does not.
    expect(band(first)).toEqual(['a', 'c']);
    first.stop();

    const second = await stay(member);
    expect(bff.records()).toBe(3);
    expect(band(second)).toEqual(['a', 'c']);
  });

  it('takes a page kept from before the login for the member, until the session ends', async () => {
    closeOnDevice('b');
    const bff = stubNotices({
      banner: [bundle([notice('a'), notice('b')])],
      closed: [closedRecord('a'), closedRecord('a'), signedOut],
    });
    (await stay(member)).stop();

    // The browser goes back to a page the server drew without a login.
    const back = await stay(visitor);
    expect(band(back)).toEqual(['b']);
    back.close('b');
    expect(bff.closes()).toEqual([{ noticeId: 'b' }]);
    back.stop();

    expect(band(await stay(visitor))).toEqual(['a']);
    expect(bff.records()).toBe(3);
    await stay(visitor);
    expect(bff.records()).toBe(3);
  });

  it('remembers on the device a close that found the session ended', async () => {
    stubNotices({ banner: [bundle([notice('a'), notice('b')])], close: [signedOut] });
    const notices = await stay(member);
    notices.close('a');
    await settle();
    expect(band(notices)).toEqual(['b']);
    expect([...closedOnDevice()]).toEqual(['a']);
  });
});

describe('cutting the calls that can renew the login cookies', () => {
  it('cuts the record read and a save when the page goes', async () => {
    const never = new Promise<never>(() => undefined);
    const bff = stubNotices({
      banner: [bundle([notice('a'), notice('b')])],
      closed: [closedRecord(), never],
      close: [never],
    });
    const saving = await stay(member);
    saving.close('a');
    await settle();
    expect(bff.signalOf('close')?.aborted).toBe(false);
    saving.stop();
    expect(bff.signalOf('close')?.aborted).toBe(true);

    const reading = await stay(member);
    expect(bff.signalOf('closed')?.aborted).toBe(false);
    reading.stop();
    expect(bff.signalOf('closed')?.aborted).toBe(true);
  });

  it('cuts them at a logout, makes no new one, and goes on when the logout failed', async () => {
    const never = new Promise<never>(() => undefined);
    const bff = stubNotices({
      banner: [bundle([notice('a'), notice('b')])],
      closed: [never, closedRecord()],
    });
    const notices = await stay(member);
    notices.stopRecord();
    expect(bff.signalOf('closed')?.aborted).toBe(true);
    await pass(2_000);
    notices.close('a');
    notices.visit();
    await settle();
    expect(bff.records()).toBe(1);
    expect(bff.closes()).toEqual([]);

    notices.allowRecord();
    await settle();
    expect(bff.records()).toBe(2);
    expect(bff.closes()).toEqual([{ noticeId: 'a' }]);
  });

  it.each([
    ['answers during the logout', false],
    ['never answers', true],
  ])('opens no window during a logout when its text %s', async (_name, never) => {
    const late = later<ReturnType<typeof noticeText>>();
    const bff = stubNotices({
      banner: [bundle([critical('a')])],
      texts: { a: [late.promise, noticeText('a')] },
    });
    const notices = await stay(arrival);
    expect(bff.texts()).toEqual(['a']);
    notices.stopRecord();
    expect(bff.signalOf('text')?.aborted).toBe(true);
    if (!never) late.answer(noticeText('a'));
    notices.visit();
    await pass(2_000);
    expect(windowOf(notices)).toEqual([]);
    expect(bff.texts()).toEqual(['a']);

    notices.allowRecord();
    await settle();
    expect(windowOf(notices)).toEqual(['a']);
    expect(textsOf(notices)).toEqual(['공지 a 본문']);
    expect(bff.texts()).toEqual(['a', 'a']);
  });

  it('keeps the window that is open at the logout', async () => {
    const bff = stubNotices({ banner: [bundle([critical('a')])] });
    const notices = await stay(arrival);
    notices.stopRecord();
    notices.allowRecord();
    await settle();
    expect(windowOf(notices)).toEqual(['a']);
    expect(bff.texts()).toEqual(['a']);
  });

  it('waits with the record until the page says the member is signed in', async () => {
    const bff = stubNotices({ banner: [bundle([critical('a')])] });
    const notices = await stay({ ...arrival, recordAllowed: false });
    expect(bff.records()).toBe(0);
    notices.allowRecord();
    await settle();
    expect(bff.records()).toBe(1);
    expect(windowOf(notices)).toEqual(['a']);
  });
});

describe('the end of a notice (FA-08)', () => {
  // The device's clock against the service's; the service's time decides.
  it.each([
    ['right', 0],
    ['a minute fast', -60_000],
    ['a minute slow', 60_000],
  ])('reads the bundle again when it ends, with a clock that is %s', async (_name, gap) => {
    const end = isoIn(gap + 10_000);
    const bff = stubNotices({
      banner: [
        bundle([notice('a', { expiresAt: end }), notice('b')], headerIn(gap)),
        bundle([notice('b')], headerIn(gap + 10_000)),
      ],
    });
    const notices = await stay(visitor);
    await pass(9_999);
    expect(bff.banners()).toBe(1);
    expect(band(notices)).toEqual(['a', 'b']);
    await pass(1);
    expect(bff.banners()).toBe(2);
    expect(band(notices)).toEqual(['b']);
  });

  it('reads twice more when the answer still has the ended notice, then leaves it out for good', async () => {
    const ended = notice('a', { expiresAt: isoIn(1_000) });
    const bff = stubNotices({ banner: [bundle([ended, notice('b')])] });
    const notices = await stay(visitor);
    await pass(1_000);
    expect(bff.banners()).toBe(2);
    await pass(2_000);
    expect(bff.banners()).toBe(3);
    expect(band(notices)).toEqual(['a', 'b']);
    await pass(2_000);
    expect(bff.banners()).toBe(4);
    expect(band(notices)).toEqual(['b']);
    await pass(60_000);
    expect(bff.banners()).toBe(4);

    // The next page's answer still has it: no more reads for a notice already left out.
    notices.visit();
    await pass(10_000);
    expect(bff.banners()).toBe(5);
    expect(band(notices)).toEqual(['b']);
  });

  it('leaves the ended notice out itself when the read fails, at the end and on a page change', async () => {
    const ending = notice('a', { expiresAt: isoIn(1_000) });
    stubNotices({ banner: [bundle([ending, notice('b')]), 'offline'] });
    const notices = await stay(visitor);
    await pass(1_000);
    expect(band(notices)).toEqual(['b']);

    forgetPageMemory();
    const never = new Promise<never>(() => undefined);
    stubNotices({ banner: [bundle([notice('c', { expiresAt: isoIn(1_000) })]), never, 'offline'] });
    const other = await stay(visitor);
    await pass(1_000);
    expect(band(other)).toEqual(['c']);
    other.visit();
    await settle();
    expect(band(other)).toEqual([]);
  });

  it('reads nothing more once the page is gone, though its bundle was still on the way', async () => {
    const late = later<ReturnType<typeof bundle>>();
    const bff = stubNotices({ banner: [late.promise] });
    const notices = await stay(visitor);
    notices.stop();
    late.answer(bundle([notice('a', { expiresAt: isoIn(1_000) })]));
    await pass(10_000);
    expect(bff.banners()).toBe(1);
  });

  it('waits for an end further away than one timer can count', async () => {
    const month = 30 * 24 * 60 * 60 * 1_000;
    const bff = stubNotices({
      banner: [bundle([notice('a', { expiresAt: isoIn(month) })]), bundle([])],
    });
    const notices = await stay(visitor);
    await pass(month - 1);
    expect(bff.banners()).toBe(1);
    await pass(1);
    expect(bff.banners()).toBe(2);
    expect(band(notices)).toEqual([]);
  });

  it('keeps the open window past the end', async () => {
    stubNotices({
      banner: [
        bundle([notice('a', { severity: 'CRITICAL', expiresAt: isoIn(1_000) })]),
        bundle([]),
      ],
    });
    const notices = await stay(arrival);
    await pass(1_000);
    expect(band(notices)).toEqual([]);
    expect(windowOf(notices)).toEqual(['a']);
  });
});
