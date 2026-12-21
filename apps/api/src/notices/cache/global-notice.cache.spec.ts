import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noticeSeveritySchema } from '@repo/shared/notices';
import type { GlobalNoticeQuery } from '../queries/global-notice.query.js';
import type { GlobalNoticeRepository } from '../repositories/global-notice.repository.js';
import {
  GLOBAL_NOTICE_CACHE_MAX_DETAILS,
  GLOBAL_NOTICE_CACHE_MAX_PAGES,
  GLOBAL_NOTICE_CACHE_TTL_MS,
  GlobalNoticeCache,
} from './global-notice.cache.js';

const DATABASE_START_MS = Date.parse('2026-07-03T00:00:00.000Z');

describe('GlobalNoticeCache', () => {
  let elapsedMs = 0;

  beforeEach(() => {
    elapsedMs = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => 5_000 + elapsedMs);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const at = (ms: number) => new Date(DATABASE_START_MS + ms);
  const notice = (expiresAt: Date | null = null) => ({
    id: 'notice-1',
    expiresAt: expiresAt?.toISOString() ?? null,
  });

  function setup(expiresAt: Date | null = null) {
    const page = () =>
      Promise.resolve({
        items: [notice(expiresAt)],
        pageInfo: { hasNextPage: false, nextCursor: null },
      });
    const list = vi.fn(page);
    const banner = vi.fn(page);
    const get = vi.fn((_noticeId: string) => Promise.resolve({ notice: notice(expiresAt) }));
    const getDatabaseNow = vi.fn(() => Promise.resolve(at(elapsedMs)));
    const findNextStart = vi.fn((_window: { after: Date; until: Date }) =>
      Promise.resolve<Date | null>(null),
    );
    const cache = new GlobalNoticeCache(
      { list, banner, get } as unknown as GlobalNoticeQuery,
      { getDatabaseNow, findNextStart } as unknown as GlobalNoticeRepository,
    );
    return { cache, list, banner, get, getDatabaseNow, findNextStart };
  }

  it('같은 순간의 같은 읽기는 읽기 묶음 하나를 함께 쓴다', async () => {
    const { cache, banner, list, get, getDatabaseNow, findNextStart } = setup();

    await Promise.all(
      Array.from({ length: 20 }, () => [
        cache.banner(),
        cache.list({ limit: 3 }),
        cache.get('notice-1'),
      ]).flat(),
    );

    for (const read of [banner, list, get]) expect(read).toHaveBeenCalledTimes(1);
    // The banner and the list each read the database time and the next start; a notice without an end needs neither.
    expect(getDatabaseNow).toHaveBeenCalledTimes(2);
    expect(findNextStart).toHaveBeenCalledTimes(2);
  });

  it('30초 안에는 다시 쓰고 30초가 되면 다시 읽는다', async () => {
    const { cache, banner, get } = setup();
    const readAll = () => Promise.all([cache.banner(), cache.get('notice-1')]);

    await readAll();
    elapsedMs = GLOBAL_NOTICE_CACHE_TTL_MS - 1;
    await readAll();
    expect(banner).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);

    elapsedMs = GLOBAL_NOTICE_CACHE_TTL_MS;
    await readAll();
    expect(banner).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('30초 안에 시작할 예약이 있으면 띠와 목록을 그 시각에 다시 읽는다', async () => {
    const { cache, banner, list, findNextStart } = setup();
    findNextStart.mockResolvedValueOnce(at(20_000)).mockResolvedValueOnce(at(20_000));

    await cache.banner();
    await cache.list({ limit: 3 });
    expect(findNextStart).toHaveBeenCalledWith({
      after: at(0),
      until: at(GLOBAL_NOTICE_CACHE_TTL_MS),
    });

    elapsedMs = 19_999;
    await cache.banner();
    await cache.list({ limit: 3 });
    expect(banner).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(1);

    elapsedMs = 20_000;
    await cache.banner();
    await cache.list({ limit: 3 });
    expect(banner).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('담긴 공지의 게시 끝이 30초보다 이르면 그 시각에 다시 읽는다', async () => {
    const { cache, banner, list, get } = setup(at(10_000));
    const readAll = () =>
      Promise.all([cache.banner(), cache.list({ limit: 3 }), cache.get('notice-1')]);

    await readAll();
    elapsedMs = 9_999;
    await readAll();
    for (const read of [banner, list, get]) expect(read).toHaveBeenCalledTimes(1);

    elapsedMs = 10_000;
    await readAll();
    for (const read of [banner, list, get]) expect(read).toHaveBeenCalledTimes(2);
  });

  it('DB 시각을 기다린 시간만큼 답이 늦게 끝나지 않는다', async () => {
    const { cache, get, getDatabaseNow } = setup(at(10_000));
    getDatabaseNow.mockImplementationOnce(() => {
      const readAt = at(elapsedMs);
      elapsedMs += 400;
      return Promise.resolve(readAt);
    });

    await cache.get('notice-1');
    elapsedMs = 10_000;
    await cache.get('notice-1');

    expect(get).toHaveBeenCalledTimes(2);
  });

  it('cursor가 있는 쪽은 매번 읽고, 중요도와 개수마다 따로 남긴다', async () => {
    const { cache, list } = setup();

    await cache.list({ limit: 3, cursor: 'cursor-1' });
    await cache.list({ limit: 3, cursor: 'cursor-1' });
    await cache.list({ limit: 3 });
    await cache.list({ limit: 3, severity: null });
    await cache.list({ limit: 4 });
    await cache.list({ limit: 3, severity: 'WARNING' });

    expect(list.mock.calls).toEqual([
      [{ limit: 3, cursor: 'cursor-1' }],
      [{ limit: 3, cursor: 'cursor-1' }],
      [{ limit: 3, severity: null }],
      [{ limit: 4, severity: null }],
      [{ limit: 3, severity: 'WARNING' }],
    ]);
  });

  it('첫 쪽은 모든 중요도와 개수를 함께 담고, 상세 id를 아무리 바꿔도 밀려나지 않는다', async () => {
    const { cache, banner, list, get } = setup();
    const readPages = async () => {
      await cache.banner();
      for (const severity of [null, ...noticeSeveritySchema.options]) {
        for (let limit = 1; limit <= 20; limit += 1) await cache.list({ limit, severity });
      }
    };

    await readPages();
    expect(1 + list.mock.calls.length).toBe(GLOBAL_NOTICE_CACHE_MAX_PAGES);
    for (let index = 0; index <= GLOBAL_NOTICE_CACHE_MAX_DETAILS; index += 1) {
      await cache.get(`notice-${String(index)}`);
    }
    await readPages();

    expect(banner).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(GLOBAL_NOTICE_CACHE_MAX_PAGES - 1);
    get.mockClear();
    await cache.get('notice-1');
    expect(get).not.toHaveBeenCalled();
    await cache.get('notice-0');
    expect(get).toHaveBeenCalledExactlyOnceWith('notice-0');
  });

  it('실패한 읽기와 없는 공지는 남기지 않는다', async () => {
    const { cache, banner, get, findNextStart } = setup();
    get.mockRejectedValueOnce(new Error('not found'));
    findNextStart.mockRejectedValueOnce(new Error('database down'));

    await expect(cache.get('notice-1')).rejects.toThrow('not found');
    await expect(cache.get('notice-1')).resolves.toEqual({ notice: notice() });
    await expect(cache.banner()).rejects.toThrow('database down');
    await expect(cache.banner()).resolves.toMatchObject({ items: [notice()] });
    expect(banner).toHaveBeenCalledTimes(1);
  });

  it('비운 뒤에는 다시 읽는다', async () => {
    const { cache, banner, get } = setup();

    await Promise.all([cache.banner(), cache.get('notice-1')]);
    cache.clear();
    await Promise.all([cache.banner(), cache.get('notice-1')]);

    expect(banner).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(2);
  });
});
