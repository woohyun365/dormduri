import {
  productMetricRate,
  productMetricsResponseSchema,
  type ProductMetricsQuery,
} from '@repo/product-metrics-contract';
import { describe, expect, it } from 'vitest';
import {
  daysOf,
  planReport,
  type CountedPeriods,
  type StoredSeason,
} from './report-plan-policy.js';
import { buildReport, type StoredCohort, type StoredCount } from './report-policy.js';

const TODAY = '2027-03-01';
const WEEKS = ['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22'] as const;
const DAYS = daysOf({ startsOn: '2027-01-04', endsOn: '2027-02-28' });
const COUNTED: CountedPeriods = {
  VISIT_DAY: new Set([...DAYS, TODAY]),
  DATABASE_DAY: new Set(DAYS),
  WEEK: new Set(DAYS.filter((_, index) => index % 7 === 0)),
};

const count = (
  metric: string,
  startsOn: string,
  value: number,
  [axis, name] = ['ALL', 'ALL'],
): StoredCount => ({ metric, startsOn, axis: axis, value: name, count: value });
const cohort = (overrides: Partial<StoredCohort>): StoredCohort => ({
  startsOn: '2027-02-22',
  cohortKind: 'SIGNUP_WEEK',
  cohort: '2027-02-01',
  axis: 'ALL',
  value: 'ALL',
  weeksLater: 3,
  initialCount: 20,
  stayedCount: 12,
  ...overrides,
});

const report = ({
  query = { range: 'FOUR_WEEKS' },
  counted = COUNTED,
  counts = [],
  cohorts = [],
  seasons = [],
}: {
  query?: ProductMetricsQuery;
  counted?: CountedPeriods;
  counts?: StoredCount[];
  cohorts?: StoredCohort[];
  seasons?: StoredSeason[];
}) =>
  // Every report is one the shared contract lets through.
  productMetricsResponseSchema.parse(
    buildReport(query, planReport(query, TODAY, counted, seasons), {
      counted,
      counts,
      cohorts,
      seasons,
    }),
  );
const without = (kind: keyof CountedPeriods, ...missing: string[]): CountedPeriods => ({
  ...COUNTED,
  [kind]: new Set([...COUNTED[kind]].filter((day) => !missing.includes(day))),
});

describe('product report', () => {
  it('adds the ended days of the range and not today or the days before it', () => {
    const { days, steps, previousSteps } = report({
      counts: [
        count('visited', TODAY, 1000),
        count('visited', '2027-02-28', 30),
        count('visited', '2027-02-01', 10),
        count('visited', '2027-01-31', 7),
        count('signup_opened', '2027-02-10', 12),
        count('school_email_verified', '2027-02-10', 8),
        count('signed_up', '2027-02-11', 6),
        count('signed_up', '2027-01-05', 2),
      ],
    });
    expect(days).toMatchObject({ startsOn: '2027-02-01', endsOn: '2027-02-28' });
    expect(steps).toEqual({
      visited: 40,
      signupOpened: 12,
      schoolEmailVerified: 8,
      signedUp: 6,
    });
    expect(previousSteps).toEqual({ visited: 7, signedUp: 2 });
  });

  it('gives the two sides of each share: of a step, a channel and a cohort', () => {
    const { steps, channels, signupCohorts } = report({
      counts: [
        count('visited', '2027-02-10', 40),
        count('signup_opened', '2027-02-10', 20),
        count('school_email_verified', '2027-02-10', 10),
        count('signed_up', '2027-02-10', 9),
        count('visited', '2027-02-10', 25, ['CHANNEL', 'SEARCH']),
        count('signed_up', '2027-02-10', 5, ['CHANNEL', 'SEARCH']),
        // Browsers that keep no cookie sign up without a visit.
        count('visited', '2027-02-10', 15, ['CHANNEL', 'UNKNOWN']),
        count('signed_up', '2027-02-10', 16, ['CHANNEL', 'UNKNOWN']),
      ],
      cohorts: [cohort({})],
    });
    const rates = [
      productMetricRate({ part: steps.signedUp, base: steps.visited }),
      productMetricRate({ part: steps.signupOpened, base: steps.visited }),
      productMetricRate({ part: steps.schoolEmailVerified, base: steps.signupOpened }),
      productMetricRate({ part: steps.signedUp, base: steps.schoolEmailVerified }),
    ];
    expect(rates).toEqual([9 / 40, 20 / 40, 10 / 20, 9 / 10]);
    expect(
      channels.map(({ channel, visited, signedUp }) => [
        channel,
        productMetricRate({ part: signedUp, base: visited }),
      ]),
    ).toEqual([
      ['SEARCH', 5 / 25],
      ['UNKNOWN', null],
    ]);
    const share = signupCohorts[0]?.weeks[3]?.share;
    expect(productMetricRate({ part: share!.stayed, base: share!.initial })).toBe(12 / 20);
  });

  it('tells a week nobody came from a week that was not counted', () => {
    const { weeks } = report({
      counted: without('WEEK', '2027-02-08'),
      counts: [count('member_active', '2027-02-01', 5)],
    });
    expect(weeks.map(({ startsOn, active }) => [startsOn, active])).toEqual([
      ['2027-02-01', 5],
      ['2027-02-08', null],
      ['2027-02-15', 0],
      ['2027-02-22', 0],
    ]);
    expect(weeks[1]).toMatchObject({ withdrew: null, reportsReceived: null, blocked: null });
    expect(weeks[2]).toMatchObject({ withdrew: 0, reportsReceived: 0, blocked: 0 });
  });

  it('adds the days with both visits and signups only, so the two sides of a share are of the same days', () => {
    const search = ['CHANNEL', 'SEARCH'] as [string, string];
    const { days, steps, channels, weeks, previousSteps } = report({
      counted: {
        ...without('VISIT_DAY', '2027-02-10', '2027-01-20'),
        DATABASE_DAY: without('DATABASE_DAY', '2027-02-17').DATABASE_DAY,
      },
      counts: [
        // No visits were counted on this day, so its signups are left out too.
        count('signed_up', '2027-02-10', 2),
        count('signed_up', '2027-02-10', 2, search),
        // And no signups on this one.
        count('visited', '2027-02-17', 50),
        count('visited', '2027-02-17', 50, search),
        count('visited', '2027-02-11', 12),
        count('visited', '2027-02-11', 12, search),
        count('signed_up', '2027-02-11', 3),
        count('signed_up', '2027-02-11', 3, search),
        count('visited', '2027-01-21', 4),
      ],
    });
    expect(days).toMatchObject({ daysNotCounted: 2 });
    expect(steps).toMatchObject({ visited: 12, signedUp: 3 });
    expect(channels).toMatchObject([{ channel: 'SEARCH', visited: 12, signedUp: 3 }]);
    // A week holds one count at a time, so its signups stay.
    expect(weeks[1]).toMatchObject({ startsOn: '2027-02-08', visited: null, signedUp: 5 });
    expect(weeks[2]).toMatchObject({ startsOn: '2027-02-15', visited: 50, signedUp: null });
    expect(previousSteps).toEqual({ visited: null, signedUp: 0 });
  });

  it('changes the active members and the ones who stayed with the campus, and nothing else', () => {
    const counts = [
      count('visited', '2027-02-10', 40),
      count('signed_up', '2027-02-10', 9),
      count('member_active', '2027-02-22', 30),
      count('member_active', '2027-02-22', 11, ['CAMPUS', 'SAMCHEOK']),
      count('member_withdrew', '2027-02-22', 3),
    ];
    const cohorts = [
      cohort({ cohort: '2027-01-25', weeksLater: 4 }),
      cohort({
        cohort: '2027-01-25',
        weeksLater: 4,
        axis: 'CAMPUS',
        value: 'SAMCHEOK',
        initialCount: 8,
        stayedCount: 3,
      }),
    ];
    const all = report({ counts, cohorts });
    const campus = report({
      query: { range: 'FOUR_WEEKS', campus: 'SAMCHEOK' },
      counts,
      cohorts,
    });
    expect(all.weeks[3]).toMatchObject({
      active: 30,
      stayedAfterFourWeeks: { initial: 20, stayed: 12 },
    });
    expect(campus.weeks[3]).toMatchObject({
      active: 11,
      stayedAfterFourWeeks: { initial: 8, stayed: 3 },
    });
    expect(campus.steps).toEqual(all.steps);
    expect(campus.weeks[3]?.withdrew).toBe(3);
  });

  it('adds the signup weeks that reached their fourth week in the range, by channel', () => {
    const search = { axis: 'CHANNEL', value: 'SEARCH', weeksLater: 4 };
    const { channels } = report({
      cohorts: [
        cohort({ ...search, startsOn: WEEKS[0], cohort: '2027-01-04', initialCount: 7 }),
        cohort({ ...search, startsOn: WEEKS[1], cohort: '2027-01-11', initialCount: 5 }),
        cohort({ ...search, startsOn: WEEKS[1], cohort: '2027-01-18', weeksLater: 3 }),
        cohort({ ...search, startsOn: WEEKS[1], cohort: '2027-01-04', weeksLater: 5 }),
      ],
    });
    expect(channels).toEqual([
      {
        channel: 'SEARCH',
        visited: 0,
        signedUp: 0,
        stayedAfterFourWeeks: { initial: 12, stayed: 24 },
      },
    ]);
  });

  it('follows a signup week to the last ended week, with null for a week that was not counted', () => {
    const { signupCohorts } = report({
      cohorts: [
        cohort({ startsOn: '2027-02-01', weeksLater: 0, stayedCount: 20 }),
        cohort({ startsOn: '2027-02-15', weeksLater: 2, stayedCount: 0 }),
        cohort({ cohort: '2027-01-04', weeksLater: 7 }),
      ],
    });
    expect(signupCohorts).toEqual([
      {
        weekStartsOn: '2027-02-01',
        weeks: [
          { weeksLater: 0, share: { initial: 20, stayed: 20 } },
          { weeksLater: 1, share: null },
          { weeksLater: 2, share: { initial: 20, stayed: 0 } },
          { weeksLater: 3, share: null },
        ],
      },
    ]);
  });

  it('shows the seasons that were followed, the newest first, and one campus when it is asked for', () => {
    const season = (id: string, campus: 'CHUNCHEON' | 'SAMCHEOK', matchingStartsOn: string) => ({
      id,
      name: id,
      campus,
      academicYear: Number(matchingStartsOn.slice(0, 4)),
      semester: 1,
      matchingStartsOn,
      endsOn: '2027-06-20',
    });
    const stored = {
      seasons: [
        season('old', 'CHUNCHEON', '2026-03-02'),
        season('new', 'CHUNCHEON', '2027-02-08'),
        season('other', 'SAMCHEOK', '2027-02-08'),
        season('not followed', 'SAMCHEOK', '2026-03-02'),
      ],
      cohorts: ['old', 'new', 'other'].map((id) =>
        cohort({ cohortKind: 'SEASON', cohort: id, weeksLater: 1 }),
      ),
    };
    const idsOf = ({ seasonCohorts }: ReturnType<typeof report>) =>
      seasonCohorts.map(({ seasonId }) => seasonId);
    expect(idsOf(report(stored))).toEqual(['new', 'other', 'old']);
    expect(
      idsOf(report({ ...stored, query: { range: 'FOUR_WEEKS', campus: 'SAMCHEOK' } })),
    ).toEqual(['other']);
    expect(report(stored).seasonCohorts[0]?.weeks).toEqual([
      { weeksLater: 0, share: null },
      { weeksLater: 1, share: { initial: 20, stayed: 12 } },
    ]);
  });
});
