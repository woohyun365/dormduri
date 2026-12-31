import {
  addDays,
  entryChannelSchema,
  PRODUCT_METRIC_ALL_VALUE,
  PRODUCT_METRICS,
  SIGNUP_COHORT_LAST_WEEK,
  weeksAfter,
  type ProductMetricAxis,
  type ProductMetricCohortKind,
  type ProductMetricName,
  type ProductMetricsQuery,
  type ProductMetricsResponse,
} from '@repo/product-metrics-contract';
import {
  daysOf,
  type CountedPeriods,
  type DaySpan,
  type ReportPlan,
  type StoredSeason,
} from './report-plan-policy.js';

/** How long after the signup a member counts as one who stayed. */
export const STAYED_WEEKS = 4;

export interface StoredCount {
  readonly startsOn: string;
  readonly metric: string;
  readonly axis: string;
  readonly value: string;
  readonly count: number;
}

export interface StoredCohort {
  /** The week that was counted. */
  readonly startsOn: string;
  readonly cohortKind: string;
  readonly cohort: string;
  readonly axis: string;
  readonly value: string;
  readonly weeksLater: number;
  readonly initialCount: number;
  readonly stayedCount: number;
}

export interface StoredReport {
  readonly counted: CountedPeriods;
  readonly counts: readonly StoredCount[];
  readonly cohorts: readonly StoredCohort[];
  readonly seasons: readonly StoredSeason[];
}

type CohortShare = ProductMetricsResponse['signupCohorts'][number]['weeks'][number]['share'];
type Split = readonly [axis: ProductMetricAxis, value: string];
const ALL: Split = ['ALL', PRODUCT_METRIC_ALL_VALUE];

/** The rows a campus changes: the active members and the members who stayed. */
export function memberSplit(campus: ProductMetricsQuery['campus']): Split {
  return campus === undefined ? ALL : ['CAMPUS', campus];
}

/**
 * The report of the stored sums. A period without its row was not counted: its week is null, its day is left out of the
 * sums and is counted as left out. A period with its row and no sum is zero. No share is worked out here.
 */
export function buildReport(
  { range, campus }: ProductMetricsQuery,
  plan: ReportPlan,
  stored: StoredReport,
): ProductMetricsResponse {
  const { counted } = stored;
  const countOf = countReader(stored.counts);
  const isCounted = (metric: ProductMetricName, startsOn: string) =>
    counted[PRODUCT_METRICS[metric].period].has(startsOn);
  const sumOf = (metric: ProductMetricName, days: readonly string[], split: Split = ALL) =>
    days
      .filter((day) => isCounted(metric, day))
      .reduce((sum, day) => sum + countOf(metric, day, split), 0);
  /** Null as soon as one of the days was not counted: a sum with a hole is not compared with another. */
  const wholeSumOf = (metric: ProductMetricName, span: DaySpan | null) => {
    if (span === null) return null;
    const days = daysOf(span);
    return days.every((day) => isCounted(metric, day)) ? sumOf(metric, days) : null;
  };
  const weekCount = (metric: ProductMetricName, week: string | undefined, split: Split = ALL) =>
    week !== undefined && isCounted(metric, week) ? countOf(metric, week, split) : null;

  const members = memberSplit(campus);
  const signups = stored.cohorts.filter(({ cohortKind }) => cohortKind === 'SIGNUP_WEEK');
  const stayedIn = (weeks: readonly string[], split: Split) =>
    addShares(
      signups.filter(
        ({ startsOn, weeksLater, axis, value }) =>
          weeksLater === STAYED_WEEKS &&
          axis === split[0] &&
          value === split[1] &&
          weeks.includes(startsOn),
      ),
    );

  const days = plan.days === null ? [] : daysOf(plan.days);
  const notCounted = (metric: ProductMetricName) =>
    days.filter((day) => !isCounted(metric, day)).length;
  return {
    range,
    campus: campus ?? null,
    countingSince: plan.countingSince,
    days: plan.days && {
      ...plan.days,
      visitDaysNotCounted: notCounted('visited'),
      signupDaysNotCounted: notCounted('signed_up'),
    },
    steps: {
      visited: sumOf('visited', days),
      signupOpened: sumOf('signup_opened', days),
      schoolEmailVerified: sumOf('school_email_verified', days),
      signedUp: sumOf('signed_up', days),
    },
    previousSteps: {
      visited: wholeSumOf('visited', plan.previousDays),
      signedUp: wholeSumOf('signed_up', plan.previousDays),
    },
    channels: entryChannelSchema.options
      .map((channel) => ({
        channel,
        visited: sumOf('visited', days, ['CHANNEL', channel]),
        signedUp: sumOf('signed_up', days, ['CHANNEL', channel]),
        stayedAfterFourWeeks: stayedIn(plan.weeks, ['CHANNEL', channel]),
      }))
      .filter(
        ({ visited, signedUp, stayedAfterFourWeeks }) =>
          visited > 0 || signedUp > 0 || stayedAfterFourWeeks !== null,
      ),
    weeks: plan.weeks.map((startsOn) => {
      const span = { startsOn, endsOn: addDays(startsOn, 6) };
      return {
        startsOn,
        visited: wholeSumOf('visited', span),
        signedUp: wholeSumOf('signed_up', span),
        active: weekCount('member_active', startsOn, members),
        stayedAfterFourWeeks: stayedIn([startsOn], members),
        previousSeasonActive: weekCount(
          'member_active',
          plan.previousSeasonWeeks.get(startsOn),
          members,
        ),
        withdrew: weekCount('member_withdrew', startsOn),
        reportsReceived: weekCount('report_received', startsOn),
        blocked: weekCount('member_blocked', startsOn),
      };
    }),
    signupCohorts: signupCohorts(plan.weeks, signups, members),
    seasonCohorts: seasonCohorts(campus, stored),
  };
}

function countReader(counts: readonly StoredCount[]) {
  const key = (metric: string, startsOn: string, axis: string, value: string) =>
    [metric, startsOn, axis, value].join(' ');
  const stored = new Map(
    counts.map(({ metric, startsOn, axis, value, count }) => [
      key(metric, startsOn, axis, value),
      count,
    ]),
  );
  return (metric: ProductMetricName, startsOn: string, [axis, value]: Split) =>
    stored.get(key(metric, startsOn, axis, value)) ?? 0;
}

function shareOf({ initialCount, stayedCount }: StoredCohort): NonNullable<CohortShare> {
  return { initial: initialCount, stayed: stayedCount };
}

function addShares(rows: readonly StoredCohort[]): CohortShare {
  return rows.map(shareOf).reduce<CohortShare>(
    (sum, { initial, stayed }) => ({
      initial: (sum?.initial ?? 0) + initial,
      stayed: (sum?.stayed ?? 0) + stayed,
    }),
    null,
  );
}

function cohortWeeks(rows: readonly StoredCohort[], lastWeek: number) {
  const byWeek = new Map(rows.map((row) => [row.weeksLater, shareOf(row)]));
  return Array.from({ length: lastWeek + 1 }, (_, weeksLater) => ({
    weeksLater,
    share: byWeek.get(weeksLater) ?? null,
  }));
}

function signupCohorts(
  weeks: readonly string[],
  signups: readonly StoredCohort[],
  [axis, value]: Split,
): ProductMetricsResponse['signupCohorts'] {
  const lastWeek = weeks.at(-1);
  if (lastWeek === undefined) return [];
  return weeks.flatMap((weekStartsOn) => {
    const rows = signups.filter(
      (row) => row.cohort === weekStartsOn && row.axis === axis && row.value === value,
    );
    // A week nobody signed up in has no row, and neither has one with a day that was not counted.
    if (rows.length === 0) return [];
    const followed = Math.min(weeksAfter(weekStartsOn, lastWeek), SIGNUP_COHORT_LAST_WEEK);
    return [{ weekStartsOn, weeks: cohortWeeks(rows, followed) }];
  });
}

function seasonCohorts(
  campus: ProductMetricsQuery['campus'],
  { cohorts, seasons }: StoredReport,
): ProductMetricsResponse['seasonCohorts'] {
  const kind: ProductMetricCohortKind = 'SEASON';
  return seasons
    .filter((season) => campus === undefined || season.campus === campus)
    .toSorted(
      (left, right) =>
        right.matchingStartsOn.localeCompare(left.matchingStartsOn) ||
        left.campus.localeCompare(right.campus),
    )
    .flatMap(({ id, name, campus: seasonCampus }) => {
      const rows = cohorts.filter(({ cohortKind, cohort }) => cohortKind === kind && cohort === id);
      if (rows.length === 0) return [];
      return [
        {
          seasonId: id,
          seasonName: name,
          campus: seasonCampus,
          weeks: cohortWeeks(rows, Math.max(...rows.map(({ weeksLater }) => weeksLater))),
        },
      ];
    });
}
