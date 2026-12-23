import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundle, notice, signedOut, stubNotices } from '../test-support/noticeBff';
import { noticesApi } from './noticesApi';

const LIST = 'GET /api/notices?limit=20&severity=INFO';
const page = {
  items: [notice('n1', { severity: 'INFO' })],
  pageInfo: { hasNextPage: false, nextCursor: null },
};

describe('noticesApi', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends the list query to the BFF and checks the answer with the shared contract', async () => {
    const bff = stubNotices({ others: { [LIST]: [{ body: page }] } });
    await expect(noticesApi.list({ severity: 'INFO' })).resolves.toMatchObject({
      ok: true,
      data: { items: [{ id: 'n1' }] },
    });
    expect(bff.calls.map(({ call }) => call)).toEqual([LIST]);
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({ method: 'GET', cache: 'no-store' });
  });

  it('refuses an answer outside the contract without its body', async () => {
    stubNotices({ others: { [LIST]: [{ body: { items: [{ body: 'must-not-leak' }] } }] } });
    const answer = await noticesApi.list({ severity: 'INFO' });
    expect(answer.ok).toBe(false);
    expect(JSON.stringify(answer)).not.toContain('must-not-leak');
  });

  it('asks for the next page and for one notice by its escaped id', async () => {
    const next = 'GET /api/notices?limit=20&cursor=c%2F1';
    const one = 'GET /api/notices/a%2Fb';
    const bff = stubNotices({
      others: {
        [next]: [{ body: page }],
        [one]: [{ status: 404, body: { code: 'GLOBAL_NOTICE_NOT_FOUND' } }],
      },
    });
    await noticesApi.list({ cursor: 'c/1' });
    await expect(noticesApi.notice('a/b')).resolves.toMatchObject({ ok: false, status: 404 });
    expect(bff.calls.map(({ call }) => call)).toEqual([next, one]);
  });

  it("gives the band's notices with how far the service's clock is ahead of the device's", async () => {
    vi.useFakeTimers({ now: new Date('2026-12-22T00:00:00.000Z') });
    stubNotices({
      banner: [bundle([notice('a')], 'Tue, 22 Dec 2026 00:01:00 GMT'), bundle([notice('a')])],
    });
    await expect(noticesApi.banner()).resolves.toMatchObject({ clockGapMs: 60_000 });
    await expect(noticesApi.banner()).resolves.toMatchObject({ clockGapMs: 0 });
  });

  it.each([
    ['a closed address', { status: 503, body: {} }],
    ['an answer outside the contract', { body: { items: [{ id: 'a' }] } }],
    ['no connection', 'offline' as const],
  ])('has no band from %s', async (_name, reply) => {
    stubNotices({ banner: [reply] });
    await expect(noticesApi.banner()).resolves.toBeNull();
  });

  it('takes the empty answer of a saved close and keeps a refusal', async () => {
    const bff = stubNotices({ close: [{ status: 204 }, signedOut] });
    await expect(noticesApi.close('a')).resolves.toMatchObject({ ok: true });
    await expect(noticesApi.close('a')).resolves.toMatchObject({ ok: false, status: 401 });
    expect(bff.closes()).toEqual([{ noticeId: 'a' }, { noticeId: 'a' }]);
  });
});
