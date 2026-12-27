import { describe, expect, it } from 'vitest';
import {
  acceptsNewEnd,
  noticeStage,
  publicationStart,
  type NoticeStage,
  type NoticeWindow,
} from './notice-policy.js';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-22T03:00:00.000Z');
const BEFORE = at('2026-12-22T02:59:59.999Z');
const AFTER = at('2026-12-22T03:00:00.001Z');

const published = (publishedAt: Date, expiresAt: Date | null = null): NoticeWindow => ({
  status: 'PUBLISHED',
  publishedAt,
  expiresAt,
});

describe('notice stage (README §9)', () => {
  it.each<[string, NoticeWindow, NoticeStage]>([
    ['a draft', { status: 'DRAFT', publishedAt: null, expiresAt: null }, 'draft'],
    [
      'a draft whose planned times passed',
      { status: 'DRAFT', publishedAt: BEFORE, expiresAt: BEFORE },
      'draft',
    ],
    ['a start ahead', published(AFTER), 'scheduled'],
    ['a start at this moment', published(NOW), 'live'],
    ['a start that passed, with an end ahead', published(BEFORE, AFTER), 'live'],
    ['an end at this moment', published(BEFORE, NOW), 'ended'],
    ['an end that passed', published(at('2026-12-20T00:00:00Z'), BEFORE), 'ended'],
    ['a withdrawn notice', { ...published(BEFORE), status: 'WITHDRAWN' }, 'withdrawn'],
    [
      'a withdrawn notice whose end passed',
      { ...published(BEFORE, NOW), status: 'WITHDRAWN' },
      'withdrawn',
    ],
  ])('reads %s', (_name, notice, stage) => {
    expect(noticeStage(notice, NOW)).toBe(stage);
  });
});

describe('publication times', () => {
  it('starts now without a planned start and at the planned start ahead', () => {
    expect(publicationStart(null, null, NOW)).toEqual(NOW);
    expect(publicationStart(null, AFTER, NOW)).toEqual(NOW);
    expect(publicationStart(AFTER, null, NOW)).toEqual(AFTER);
    expect(publicationStart(AFTER, at('2026-12-23T00:00:00Z'), NOW)).toEqual(AFTER);
  });

  it('refuses a start that is not ahead and an end that is not after the start', () => {
    expect(publicationStart(NOW, null, NOW)).toBeNull();
    expect(publicationStart(BEFORE, null, NOW)).toBeNull();
    expect(publicationStart(null, NOW, NOW)).toBeNull();
    expect(publicationStart(null, BEFORE, NOW)).toBeNull();
    expect(publicationStart(AFTER, AFTER, NOW)).toBeNull();
  });

  it('takes a new end of a published notice only ahead of now and after its start', () => {
    expect(acceptsNewEnd(BEFORE, null, NOW)).toBe(true);
    expect(acceptsNewEnd(BEFORE, AFTER, NOW)).toBe(true);
    expect(acceptsNewEnd(BEFORE, NOW, NOW)).toBe(false);
    // A scheduled notice: the end is ahead of now but not after the start.
    expect(acceptsNewEnd(AFTER, AFTER, NOW)).toBe(false);
    expect(acceptsNewEnd(AFTER, at('2026-12-22T03:00:00.002Z'), NOW)).toBe(true);
  });
});
