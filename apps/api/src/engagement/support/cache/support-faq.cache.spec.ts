import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupportFaqQuery } from '../queries/support-faq.query.js';
import {
  SUPPORT_FAQ_CACHE_MAX_ENTRIES,
  SUPPORT_FAQ_CACHE_TTL_MS,
  SupportFaqCache,
} from './support-faq.cache.js';

const faq = { id: 'faq-1', category: 'OTHER', question: '질문', answer: '답변' } as const;

describe('SupportFaqCache', () => {
  let monotonicMs = 0;

  beforeEach(() => {
    monotonicMs = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonicMs);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setup() {
    const list = vi.fn(() => Promise.resolve({ items: [faq] }));
    const get = vi.fn((_articleId: string) => Promise.resolve({ item: faq }));
    const cache = new SupportFaqCache({ list, get } as unknown as SupportFaqQuery);
    return { cache, list, get };
  }

  it('30초 안의 같은 목록 요청은 DB를 다시 읽지 않고, 30초가 되면 다시 읽는다', async () => {
    const { cache, list } = setup();

    await cache.list({});
    monotonicMs += SUPPORT_FAQ_CACHE_TTL_MS - 1;
    await cache.list({});
    expect(list).toHaveBeenCalledTimes(1);

    monotonicMs += 1;
    await cache.list({});
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('위치를 적지 않은 요청은 고객센터 목록과 같고, 위치와 분류마다 따로 남긴다', async () => {
    const { cache, list } = setup();

    await cache.list({});
    await cache.list({ surface: 'SUPPORT_CENTER' });
    await cache.list({ surface: 'LANDING' });
    await cache.list({ surface: 'LANDING', category: 'SEASON' });

    expect(list.mock.calls).toEqual([
      [{ surface: 'SUPPORT_CENTER', category: null }],
      [{ surface: 'LANDING', category: null }],
      [{ surface: 'LANDING', category: 'SEASON' }],
    ]);
  });

  it('겹친 요청은 진행 중인 DB 읽기 하나를 함께 쓴다', async () => {
    const { cache, get } = setup();
    let finish: (value: { item: typeof faq }) => void = () => undefined;
    get.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    const both = Promise.all([cache.get('faq-1'), cache.get('faq-1')]);
    finish({ item: faq });

    await expect(both).resolves.toEqual([{ item: faq }, { item: faq }]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('실패한 읽기는 남기지 않아 다음 요청이 다시 읽는다', async () => {
    const { cache, get } = setup();
    get.mockRejectedValueOnce(new Error('not found'));

    await expect(cache.get('faq-1')).rejects.toThrow('not found');
    await expect(cache.get('faq-1')).resolves.toEqual({ item: faq });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('비운 뒤에는 다시 읽는다', async () => {
    const { cache, list } = setup();

    await cache.list({});
    cache.clear();
    await cache.list({});

    expect(list).toHaveBeenCalledTimes(2);
  });

  it('수를 넘으면 가장 먼저 읽은 답부터 버린다', async () => {
    const { cache, get } = setup();

    for (let index = 0; index <= SUPPORT_FAQ_CACHE_MAX_ENTRIES; index += 1) {
      await cache.get(`faq-${String(index)}`);
    }
    get.mockClear();

    await cache.get('faq-1');
    expect(get).not.toHaveBeenCalled();
    await cache.get('faq-0');
    expect(get).toHaveBeenCalledExactlyOnceWith('faq-0');
  });
});
