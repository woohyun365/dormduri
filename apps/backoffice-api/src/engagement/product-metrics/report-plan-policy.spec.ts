import { addDays } from '@repo/product-metrics-contract';
import { describe, expect, it } from 'vitest';
import {
  daysOf,
  endedDaysSince,
  planReport,
  type CountedPeriods,
  type StoredSeason,
} from './report-plan-policy.js';

/** Every period from one day to another, as the counting leaves them. */
const countedFrom = (startsOn: string, endsOn: string): CountedPeriods => {
  const days = new Set(daysOf({ startsOn, endsOn }));
  return { VISIT_DAY: new Set([...days, addDays(endsOn, 1)]), DATABASE_DAY: days, WEEK: new Set() };
};
const season = (overrides: Partial<StoredSeason>): StoredSeason => ({
  id: 'season',
  name: '시즌',
  campus: 'CHUNCHEON',
  academicYear: 2027,
  semester: 1,
  matchingStartsOn: '2027-03-03',
  endsOn: '2027-06-20',
  ...overrides,
});
const NOTHING: CountedPeriods = {
  VISIT_DAY: new Set(),
  DATABASE_DAY: new Set(),
  WEEK: new Set(),
};

describe('days and weeks of a product report', () => {
  it('has the last 28 ended days, the 28 before them and four ended weeks', () => {
    // 2027-05-26 is a Wednesday, so the week that is running is left out of the weeks and not of the days.
    const plan = planReport(
      { range: 'FOUR_WEEKS' },
      '2027-05-26',
      countedFrom('2027-01-01', '2027-05-25'),
      [],
    );
    expect(plan).toMatchObject({
      countingSince: '2027-01-01',
      days: { startsOn: '2027-04-28', endsOn: '2027-05-25' },
      previousDays: { startsOn: '2027-03-31', endsOn: '2027-04-27' },
      weeks: ['2027-04-26', '2027-05-03', '2027-05-10', '2027-05-17'],
    });
  });

  it('has the same whole weeks as days on a Monday', () => {
    const plan = planReport(
      { range: 'TWELVE_WEEKS' },
      '2027-05-24',
      countedFrom('2027-01-01', '2027-05-23'),
      [],
    );
    expect(plan.days).toEqual({ startsOn: '2027-03-01', endsOn: '2027-05-23' });
    expect(plan.weeks).toHaveLength(12);
    expect([plan.weeks[0], plan.weeks.at(-1)]).toEqual(['2027-03-01', '2027-05-17']);
  });

  it('never has a day before the counting started, nor the week it started in', () => {
    const counted = countedFrom('2027-01-01', '2027-01-12');
    expect(planReport({ range: 'FOUR_WEEKS' }, '2027-01-13', counted, [])).toMatchObject({
      days: { startsOn: '2027-01-01', endsOn: '2027-01-12' },
      weeks: ['2027-01-04'],
    });
  });

  it('has no days until the first one has ended', () => {
    const firstDay = { ...NOTHING, VISIT_DAY: new Set(['2027-01-01']) };
    expect(planReport({ range: 'FOUR_WEEKS' }, '2027-01-01', firstDay, [])).toMatchObject({
      countingSince: '2027-01-01',
      days: null,
      weeks: [],
    });
    expect(planReport({ range: 'FOUR_WEEKS' }, '2027-01-01', NOTHING, [])).toMatchObject({
      countingSince: null,
      days: null,
    });
  });

  it('ends a day earlier only while last night is not counted yet', () => {
    const endOf = (counted: CountedPeriods) =>
      planReport({ range: 'FOUR_WEEKS' }, '2027-05-26', counted, []).days?.endsOn;
    expect(endOf(countedFrom('2027-01-01', '2027-05-24'))).toBe('2027-05-24');
    // Counting that stopped longer ago is not hidden: its days are in the range as days not counted.
    expect(endOf(countedFrom('2027-01-01', '2027-05-20'))).toBe('2027-05-25');
  });

  it('waits in the night after the first day instead of showing it as not counted', () => {
    const night = { ...NOTHING, VISIT_DAY: new Set(['2027-01-01', '2027-01-02']) };
    const onSecondDay = (counted: CountedPeriods) =>
      planReport({ range: 'FOUR_WEEKS' }, '2027-01-02', counted, []).days;
    expect(onSecondDay(night)).toBeNull();
    expect(onSecondDay({ ...night, DATABASE_DAY: new Set(['2027-01-01']) })).toEqual({
      startsOn: '2027-01-01',
      endsOn: '2027-01-01',
    });
  });

  it('has the ended days since a day, and none before the counting', () => {
    const counted = countedFrom('2027-01-04', '2027-01-06');
    const since = (day: string) => endedDaysSince(day, '2027-01-07', counted);
    expect(since('2027-01-05')).toEqual(['2027-01-05', '2027-01-06']);
    expect(since('2026-12-25')).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
    expect(since('2027-01-07')).toEqual([]);
    expect(endedDaysSince('2027-01-01', '2027-01-07', NOTHING)).toEqual([]);
  });

  describe('a season', () => {
    const seasons = [
      season({ id: 'a' }),
      season({ id: 'b', campus: 'SAMCHEOK', matchingStartsOn: '2027-03-01', endsOn: '2027-06-25' }),
      season({
        id: 'c',
        academicYear: 2026,
        semester: 2,
        matchingStartsOn: '2026-09-02',
        endsOn: '2026-12-20',
      }),
      season({ id: 'd', semester: 2, matchingStartsOn: '2027-09-01', endsOn: '2027-12-20' }),
    ];
    const counted = countedFrom('2026-08-01', '2027-07-31');

    it('runs from the first start of any campus, whatever campus is asked for', () => {
      const expected = {
        days: { startsOn: '2027-03-01', endsOn: '2027-04-13' },
        previousDays: { startsOn: '2026-09-02', endsOn: '2026-10-15' },
      };
      const at = (campus?: 'CHUNCHEON') =>
        planReport(
          { range: 'SEASON', campus },
          '2027-04-14',
          countedFrom('2026-08-01', '2027-04-13'),
          seasons,
        );
      expect(at()).toMatchObject(expected);
      expect(at('CHUNCHEON')).toMatchObject(expected);
      expect(at().weeks[0]).toBe('2027-03-01');
    });

    it('stays the last season until the next one starts', () => {
      expect(planReport({ range: 'SEASON' }, '2027-08-01', counted, seasons).days).toEqual({
        startsOn: '2027-03-01',
        endsOn: '2027-06-25',
      });
    });

    it('has no days when no season has started or it ended before the counting', () => {
      const since = countedFrom('2027-07-01', '2027-07-10');
      for (const stored of [[], seasons]) {
        expect(planReport({ range: 'SEASON' }, '2027-07-11', since, stored)).toMatchObject({
          countingSince: '2027-07-01',
          days: null,
          weeks: [],
        });
      }
    });

    it('finds the same week of the season before of one campus by its number', () => {
      const plan = planReport(
        { range: 'FOUR_WEEKS', campus: 'CHUNCHEON' },
        '2027-03-22',
        counted,
        seasons,
      );
      // The matching of 2027 starts in the week of 03-01, and the one of 2026 in the week of 08-31.
      expect(plan.weeks).toEqual(['2027-02-22', '2027-03-01', '2027-03-08', '2027-03-15']);
      expect([...plan.previousSeasonWeeks]).toEqual([
        ['2027-03-01', '2026-08-31'],
        ['2027-03-08', '2026-09-07'],
        ['2027-03-15', '2026-09-14'],
      ]);
      const samcheok = planReport(
        { range: 'FOUR_WEEKS', campus: 'SAMCHEOK' },
        '2027-03-22',
        counted,
        seasons,
      );
      expect(samcheok.previousSeasonWeeks.size).toBe(0);
      expect(
        planReport({ range: 'FOUR_WEEKS' }, '2027-03-22', counted, seasons).previousSeasonWeeks
          .size,
      ).toBe(0);
    });

    it('has no week of the season before once that season had ended', () => {
      const plan = planReport({ range: 'FOUR_WEEKS', campus: 'CHUNCHEON' }, '2027-03-22', counted, [
        season({}),
        season({
          id: 'short',
          academicYear: 2026,
          semester: 2,
          matchingStartsOn: '2026-09-02',
          endsOn: '2026-09-13',
        }),
      ]);
      expect([...plan.previousSeasonWeeks.keys()]).toEqual(['2027-03-01', '2027-03-08']);
    });
  });
});
