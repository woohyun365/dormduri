import { describe, expect, it } from 'vitest';
import {
  countRows,
  seasonCohortRows,
  signupCohortRows,
  signupWeekRows,
  totalRow,
  type ActiveMember,
} from './metric-rows.policy.js';

const active = (userId: string, signedUpOn: string, campus = 'CHUNCHEON'): ActiveMember => ({
  userId,
  signedUpAt: new Date(`${signedUpOn}T12:00:00+09:00`),
  campus,
  channel: 'SEARCH',
});
const all = (signupWeek: string, count: number) => ({
  signupWeek,
  axis: 'ALL' as const,
  value: 'ALL',
  count,
});

describe('countRows', () => {
  it('counts an item once in total and once on each axis it has a value on', () => {
    expect(
      countRows([
        { CHANNEL: 'SEARCH', CAMPUS: 'CHUNCHEON', LINK: null },
        { CHANNEL: 'SEARCH', CAMPUS: null, LINK: 'link' },
      ]),
    ).toEqual([
      { axis: 'ALL', value: 'ALL', count: 2 },
      { axis: 'CHANNEL', value: 'SEARCH', count: 2 },
      { axis: 'CAMPUS', value: 'CHUNCHEON', count: 1 },
      { axis: 'LINK', value: 'link', count: 1 },
    ]);
  });

  it('gives no row when there is nothing to count', () => {
    expect(countRows([])).toEqual([]);
    expect(totalRow(0)).toEqual([]);
    expect(totalRow(2)).toEqual([{ axis: 'ALL', value: 'ALL', count: 2 }]);
  });
});

describe('signupWeekRows', () => {
  const days = (from: number) =>
    Array.from({ length: 7 }, (_, index) => `2027-01-${String(from + index).padStart(2, '0')}`);
  const daily = (day: string, count: number, axis: 'ALL' | 'CAMPUS' = 'ALL', value = 'ALL') => ({
    day,
    axis,
    value,
    count,
  });

  it('adds the closed days of a week, each axis value apart', () => {
    expect(
      signupWeekRows(days(4), [
        daily('2027-01-04', 2),
        daily('2027-01-10', 1),
        daily('2027-01-10', 1, 'CAMPUS', 'SAMCHEOK'),
      ]),
    ).toEqual([
      { signupWeek: '2027-01-04', axis: 'ALL', value: 'ALL', count: 3 },
      { signupWeek: '2027-01-04', axis: 'CAMPUS', value: 'SAMCHEOK', count: 1 },
    ]);
  });

  it('leaves out a week with a day that was not counted', () => {
    const closed = [...days(4).slice(1), ...days(11)];

    expect(signupWeekRows(closed, [daily('2027-01-05', 2), daily('2027-01-11', 1)])).toEqual([
      { signupWeek: '2027-01-11', axis: 'ALL', value: 'ALL', count: 1 },
    ]);
  });
});

describe('signupCohortRows', () => {
  it('takes the members at first from the closed signups, not from who is left', () => {
    expect(
      signupCohortRows(
        '2027-01-11',
        [
          all('2027-01-04', 3),
          { signupWeek: '2027-01-04', axis: 'CAMPUS', value: 'SAMCHEOK', count: 1 },
        ],
        [active('a', '2027-01-04'), active('b', '2027-01-10'), active('c', '2027-01-11')],
      ),
    ).toEqual([
      expect.objectContaining({ axis: 'ALL', weeksLater: 1, initialCount: 3, stayedCount: 2 }),
      expect.objectContaining({ value: 'SAMCHEOK', initialCount: 1, stayedCount: 0 }),
    ]);
  });

  it('follows a signup week from its own week for 26 weeks', () => {
    const weeksLater = (week: string) =>
      signupCohortRows(week, [all('2027-01-04', 1)], []).map((row) => row.weeksLater);

    expect(weeksLater('2026-12-28')).toEqual([]);
    expect(weeksLater('2027-01-04')).toEqual([0]);
    expect(weeksLater('2027-07-05')).toEqual([26]);
    expect(weeksLater('2027-07-12')).toEqual([]);
  });

  it('does not split a signup week by promotion link', () => {
    const byLink = { signupWeek: '2027-01-04', axis: 'LINK' as const, value: 'link', count: 1 };

    expect(signupCohortRows('2027-01-04', [byLink], [])).toEqual([]);
  });
});

describe('seasonCohortRows', () => {
  it('counts the weeks from the one the matching started in and leaves out a season nobody registered for', () => {
    const season = { seasonId: 'season', matchingStartsOn: '2027-01-06', memberIds: ['a', 'b'] };

    expect(
      seasonCohortRows(
        '2027-01-11',
        [season, { ...season, seasonId: 'empty', memberIds: [] }],
        [active('a', '2026-03-01'), active('other', '2026-03-01')],
      ),
    ).toEqual([
      {
        cohortKind: 'SEASON',
        cohort: 'season',
        axis: 'ALL',
        value: 'ALL',
        weeksLater: 1,
        initialCount: 2,
        stayedCount: 1,
      },
    ]);
  });
});
