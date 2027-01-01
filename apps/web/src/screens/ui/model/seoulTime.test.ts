import { describe, expect, it } from 'vitest';
import { formatListDay, formatPeriod, formatSince } from './seoulTime';

const now = new Date('2027-01-05T03:00:00.000Z');

describe('the year of a day', () => {
  it('is two digits on a row, and only when it is not this year’s in Korea', () => {
    expect(formatListDay('2026-12-31T14:59:59.000Z', now)).toBe('26년 12월 31일');
    expect(formatListDay('2026-12-31T15:00:00.000Z', now)).toBe('1월 1일');
  });

  it('is two digits too on a row that says how long ago', () => {
    expect(formatSince('2026-12-20T03:00:00.000Z', now)).toBe('26년 12월 20일');
    expect(formatSince('2027-01-02T03:00:00.000Z', now)).toBe('1월 2일');
  });
});

describe('formatPeriod', () => {
  const period = (from: string, until: string, place: 'list' | 'page' = 'list') =>
    formatPeriod(`${from}T03:00:00.000Z`, `${until}T03:00:00.000Z`, now, place);

  it('has no year within this year', () => {
    expect(period('2027-01-02', '2027-01-09')).toEqual({ start: '1월 2일', end: '1월 9일' });
  });

  it('has the year once within another year', () => {
    expect(period('2026-12-02', '2026-12-09')).toEqual({ start: '26년 12월 2일', end: '12월 9일' });
    expect(period('2026-12-02', '2026-12-09', 'page')).toEqual({
      start: '2026년 12월 2일',
      end: '12월 9일',
    });
  });

  it('has both years when it goes over into another, this year’s too', () => {
    expect(period('2026-12-28', '2027-01-04')).toEqual({
      start: '26년 12월 28일',
      end: '27년 1월 4일',
    });
    expect(period('2026-12-28', '2027-01-04', 'page')).toEqual({
      start: '2026년 12월 28일',
      end: '2027년 1월 4일',
    });
  });
});
