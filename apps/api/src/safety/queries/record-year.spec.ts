import { listReportsQuerySchema } from '@repo/safety-contract';
import { describe, expect, it } from 'vitest';
import { findRecordYears, koreanYearRange, latestYearsFirst } from './record-year.js';

const newYear2027InKorea = new Date('2026-12-31T15:00:00.000Z');

describe('koreanYearRange', () => {
  it('한국 시간의 1월 1일부터 다음 해 1월 1일 앞까지다', () => {
    expect(koreanYearRange(2026)).toEqual({
      gte: new Date('2025-12-31T15:00:00.000Z'),
      lt: newYear2027InKorea,
    });
  });

  it('목록 계약이 받는 첫 해와 끝 해도 날짜로 읽힌다', () => {
    for (const year of [2000, 2999]) {
      expect(listReportsQuerySchema.parse({ year: String(year) }).year).toBe(year);
      const { gte, lt } = koreanYearRange(year);
      expect(lt.getTime()).toBeGreaterThan(gte.getTime());
    }
    for (const year of [1999, 3000])
      expect(listReportsQuerySchema.safeParse({ year: String(year) }).success).toBe(false);
  });
});

describe('findRecordYears', () => {
  const latestOf = (times: readonly Date[], asked: (Date | undefined)[] = []) => {
    return (before: Date | undefined) => {
      asked.push(before);
      const earlier = times.filter((time) => !before || time < before);
      return Promise.resolve(
        earlier.reduce<Date | null>((last, time) => (last && last > time ? last : time), null),
      );
    };
  };

  it('기록이 있는 해만 최신부터 주고, 해마다 한 번과 끝에 한 번 더 묻는다', async () => {
    const asked: (Date | undefined)[] = [];
    const years = await findRecordYears(
      latestOf(
        [
          new Date('2024-05-01T00:00:00.000Z'),
          new Date(newYear2027InKorea.getTime() - 1),
          newYear2027InKorea,
          new Date('2027-01-02T00:00:00.000Z'),
        ],
        asked,
      ),
    );

    expect(years).toEqual([2027, 2026, 2024]);
    expect(asked).toHaveLength(4);
  });

  it('기록이 없으면 빈 목록이다', async () => {
    expect(await findRecordYears(latestOf([]))).toEqual([]);
  });
});

describe('latestYearsFirst', () => {
  it('두 기록의 해를 한 번씩 최신부터 준다', () => {
    expect(latestYearsFirst([[2027, 2025], [2027, 2026], []])).toEqual([2027, 2026, 2025]);
  });
});
