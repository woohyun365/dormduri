import {
  PRODUCT_METRIC_ALL_VALUE,
  PRODUCT_METRIC_COHORT_AXES,
  SIGNUP_COHORT_LAST_WEEK,
  weekStartOf,
  weeksAfter,
  type ProductMetricAxis,
  type ProductMetricCohortKind,
} from '@repo/product-metrics-contract';
import { formatKstDate } from '#platform/time/kst-date.js';

/** One person or thing to count, by the value it has on each axis. A null value is not counted on that axis. */
export type AxisValues = Partial<Record<Exclude<ProductMetricAxis, 'ALL'>, string | null>>;

export interface CountRow {
  readonly axis: ProductMetricAxis;
  readonly value: string;
  readonly count: number;
}

const rowKey = (axis: string, value: string) => `${axis} ${value}`;

/** Counts every item once in total and once on each axis it has a value on. Nothing to count gives no row. */
export function countRows(items: readonly AxisValues[]): CountRow[] {
  const rows = new Map<string, { axis: ProductMetricAxis; value: string; count: number }>();
  const add = (axis: ProductMetricAxis, value: string) => {
    const key = rowKey(axis, value);
    const row = rows.get(key) ?? { axis, value, count: 0 };
    row.count += 1;
    rows.set(key, row);
  };
  for (const item of items) {
    add('ALL', PRODUCT_METRIC_ALL_VALUE);
    for (const [axis, value] of Object.entries(item)) {
      if (value) add(axis as ProductMetricAxis, value);
    }
  }
  return [...rows.values()];
}

export function totalRow(count: number): CountRow[] {
  return count > 0 ? [{ axis: 'ALL', value: PRODUCT_METRIC_ALL_VALUE, count }] : [];
}

export interface CohortRow {
  readonly cohortKind: ProductMetricCohortKind;
  /** The Monday of the signup week, or the season id. */
  readonly cohort: string;
  readonly axis: ProductMetricAxis;
  readonly value: string;
  readonly weeksLater: number;
  readonly initialCount: number;
  readonly stayedCount: number;
}

export interface ActiveMember {
  readonly userId: string;
  readonly signedUpAt: Date;
  readonly campus: string | null;
  readonly channel: string;
}

export interface SignupWeekRow extends CountRow {
  readonly signupWeek: string;
}

/**
 * The members each signup week started with, from the closed daily signups. A week with a day that was not counted has no
 * true start and is left out.
 */
export function signupWeekRows(
  closedDays: readonly string[],
  dailySignups: readonly (CountRow & { readonly day: string })[],
): SignupWeekRow[] {
  const daysClosed = new Map<string, number>();
  for (const day of closedDays) {
    const signupWeek = weekStartOf(day);
    daysClosed.set(signupWeek, (daysClosed.get(signupWeek) ?? 0) + 1);
  }
  const weeks = new Map<string, SignupWeekRow>();
  for (const { day, axis, value, count } of dailySignups) {
    const signupWeek = weekStartOf(day);
    if (daysClosed.get(signupWeek) !== 7) continue;
    const key = `${signupWeek} ${rowKey(axis, value)}`;
    weeks.set(key, { signupWeek, axis, value, count: (weeks.get(key)?.count ?? 0) + count });
  }
  return [...weeks.values()];
}

/** The first and last signup week that a week follows. */
export function signupWeeksFollowedIn(week: string): (signupWeek: string) => boolean {
  return (signupWeek) => {
    const weeksLater = weeksAfter(signupWeek, week);
    return weeksLater >= 0 && weeksLater <= SIGNUP_COHORT_LAST_WEEK;
  };
}

/**
 * How many of each signup week came back in `week`. The members a cohort started with are the closed daily signups, so
 * a withdrawal later changes neither them nor an earlier week.
 */
export function signupCohortRows(
  week: string,
  signups: readonly SignupWeekRow[],
  active: readonly ActiveMember[],
): CohortRow[] {
  const axes: readonly string[] = PRODUCT_METRIC_COHORT_AXES.SIGNUP_WEEK;
  const stayed = new Map<string, Map<string, number>>();
  for (const member of active) {
    const signupWeek = weekStartOf(formatKstDate(member.signedUpAt));
    const counts = stayed.get(signupWeek) ?? new Map<string, number>();
    for (const { axis, value } of countRows([{ CHANNEL: member.channel, CAMPUS: member.campus }])) {
      const key = rowKey(axis, value);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    stayed.set(signupWeek, counts);
  }
  const followed = signupWeeksFollowedIn(week);
  return signups
    .filter(({ signupWeek, axis }) => followed(signupWeek) && axes.includes(axis))
    .map(({ signupWeek, axis, value, count }) => ({
      cohortKind: 'SIGNUP_WEEK' as const,
      cohort: signupWeek,
      axis,
      value,
      weeksLater: weeksAfter(signupWeek, week),
      initialCount: count,
      stayedCount: stayed.get(signupWeek)?.get(rowKey(axis, value)) ?? 0,
    }));
}

/** How many of each season came back in `week`, counted from the week its matching started. */
export function seasonCohortRows(
  week: string,
  seasons: readonly {
    readonly seasonId: string;
    readonly matchingStartsOn: string;
    readonly memberIds: readonly string[];
  }[],
  active: readonly ActiveMember[],
): CohortRow[] {
  const activeIds = new Set(active.map(({ userId }) => userId));
  return seasons
    .filter(({ memberIds }) => memberIds.length > 0)
    .map(({ seasonId, matchingStartsOn, memberIds }) => ({
      cohortKind: 'SEASON' as const,
      cohort: seasonId,
      axis: 'ALL' as const,
      value: PRODUCT_METRIC_ALL_VALUE,
      weeksLater: weeksAfter(matchingStartsOn, week),
      initialCount: memberIds.length,
      stayedCount: memberIds.filter((id) => activeIds.has(id)).length,
    }));
}
