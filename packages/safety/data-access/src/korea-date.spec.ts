import { describe, expect, it } from 'vitest';
import { endOfKoreaDate, koreaDate } from './korea-date.js';

describe('한국 날짜', () => {
  it.each([
    ['2026-12-24T14:59:59.999Z', '2026-12-24T00:00:00.000Z'],
    ['2026-12-24T15:00:00.000Z', '2026-12-25T00:00:00.000Z'],
  ])('%s의 날짜는 한국 자정에 바뀐다', (instant, date) => {
    expect(koreaDate(new Date(instant)).toISOString()).toBe(date);
  });

  it('날짜의 끝은 그 날이 지난 한국 자정이고, 그때부터 다음 날짜다', () => {
    const end = endOfKoreaDate(new Date('2027-02-28T00:00:00.000Z'));

    expect(end.toISOString()).toBe('2027-02-28T15:00:00.000Z');
    expect(koreaDate(end).toISOString()).toBe('2027-03-01T00:00:00.000Z');
  });
});
