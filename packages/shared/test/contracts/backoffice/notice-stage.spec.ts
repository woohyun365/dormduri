import { describe, expect, it } from 'vitest';
import {
  newEndProblem,
  noticeStage,
  publicationTimesProblem,
  type NoticeStage,
  type NoticeWindow,
} from '../../../src/backoffice/index.js';

const NOW = '2026-12-22T03:00:00.000Z';
const BEFORE = '2026-12-22T02:59:59.999Z';
const AFTER = '2026-12-22T03:00:00.001Z';
const LATER = '2026-12-22T03:00:00.002Z';

const published = (publishedAt: string, expiresAt: string | null = null): NoticeWindow => ({
  status: 'PUBLISHED',
  publishedAt,
  expiresAt,
});

const asDate = (instant: NoticeWindow['publishedAt']) =>
  instant === null ? null : new Date(instant);

describe('notice stage', () => {
  it.each<[string, NoticeWindow, NoticeStage]>([
    ['a draft', { status: 'DRAFT', publishedAt: null, expiresAt: null }, 'draft'],
    ['a draft with a start ahead', { ...published(AFTER), status: 'DRAFT' }, 'draft'],
    ['a draft whose start passed', { ...published(BEFORE), status: 'DRAFT' }, 'draft'],
    [
      'a draft whose planned times passed',
      { ...published(BEFORE, BEFORE), status: 'DRAFT' },
      'draft',
    ],
    ['a start ahead', published(AFTER), 'scheduled'],
    ['a start at this moment', published(NOW), 'live'],
    ['a start that passed, with an end ahead', published(BEFORE, AFTER), 'live'],
    ['an end at this moment', published(BEFORE, NOW), 'ended'],
    ['an end that passed', published('2026-12-20T00:00:00Z', BEFORE), 'ended'],
    ['a withdrawn notice', { ...published(BEFORE), status: 'WITHDRAWN' }, 'withdrawn'],
    [
      'a withdrawn notice before its end',
      { ...published(BEFORE, AFTER), status: 'WITHDRAWN' },
      'withdrawn',
    ],
    [
      'a withdrawn notice whose end passed',
      { ...published(BEFORE, NOW), status: 'WITHDRAWN' },
      'withdrawn',
    ],
  ])('reads %s the same from texts and from dates', (_name, notice, stage) => {
    expect(noticeStage(notice, NOW)).toBe(stage);
    expect(
      noticeStage(
        {
          status: notice.status,
          publishedAt: asDate(notice.publishedAt),
          expiresAt: asDate(notice.expiresAt),
        },
        new Date(NOW),
      ),
    ).toBe(stage);
  });

  it('compares instants, not text, when an offset differs', () => {
    expect(noticeStage(published('2026-12-22T12:00:00.000+09:00'), NOW)).toBe('live');
  });
});

describe('publication times', () => {
  it('starts now without a planned start and at the planned start ahead', () => {
    expect(publicationTimesProblem(null, null, NOW)).toBeNull();
    expect(publicationTimesProblem(null, AFTER, NOW)).toBeNull();
    expect(publicationTimesProblem(AFTER, null, NOW)).toBeNull();
    expect(publicationTimesProblem(AFTER, '2026-12-23T00:00:00Z', NOW)).toBeNull();
  });

  it('refuses a start that is not ahead and an end that is not after the start', () => {
    expect(publicationTimesProblem(NOW, null, NOW)).toBe('START_PASSED');
    expect(publicationTimesProblem(BEFORE, null, NOW)).toBe('START_PASSED');
    expect(publicationTimesProblem(null, NOW, NOW)).toBe('END_NOT_AFTER_START');
    expect(publicationTimesProblem(null, BEFORE, NOW)).toBe('END_NOT_AFTER_START');
    expect(publicationTimesProblem(AFTER, AFTER, NOW)).toBe('END_NOT_AFTER_START');
  });

  it('takes a new end of a published notice only ahead of now and after its start', () => {
    expect(newEndProblem(BEFORE, null, NOW)).toBeNull();
    expect(newEndProblem(BEFORE, AFTER, NOW)).toBeNull();
    expect(newEndProblem(BEFORE, NOW, NOW)).toBe('END_PASSED');
    // A scheduled notice: the end is ahead of now but not after the start.
    expect(newEndProblem(AFTER, AFTER, NOW)).toBe('END_NOT_AFTER_START');
    expect(newEndProblem(AFTER, LATER, NOW)).toBeNull();
  });
});
