import {
  addDays,
  weekStartOf,
  weeksAfter,
  type ProductMetricPeriodKind,
  type ProductMetricsQuery,
  type ProductMetricsRange,
} from '@repo/product-metrics-contract';

/** Which days and weeks a report is about. Days are Korean calendar days as `YYYY-MM-DD`. */

export interface DaySpan {
  readonly startsOn: string;
  /** The last day, included. */
  readonly endsOn: string;
}

export type Campus = NonNullable<ProductMetricsQuery['campus']>;

export interface StoredSeason {
  readonly id: string;
  readonly name: string;
  readonly campus: Campus;
  readonly academicYear: number;
  readonly semester: number;
  readonly matchingStartsOn: string;
  readonly endsOn: string;
}

export type CountedPeriods = Readonly<Record<ProductMetricPeriodKind, ReadonlySet<string>>>;

export interface ReportPlan {
  readonly countingSince: string | null;
  readonly days: DaySpan | null;
  /** The days `days` is compared with. */
  readonly previousDays: DaySpan | null;
  /** The Mondays of the ended weeks, the oldest first. */
  readonly weeks: readonly string[];
  /** For a week above, the same week of the season before at the campus asked for. */
  readonly previousSeasonWeeks: ReadonlyMap<string, string>;
}

const WEEKS_OF_RANGE = { FOUR_WEEKS: 4, TWELVE_WEEKS: 12 } as const satisfies Record<
  Exclude<ProductMetricsRange, 'SEASON'>,
  number
>;

const EMPTY = { days: null, previousDays: null, weeks: [], previousSeasonWeeks: new Map() };

export function planReport(
  { range, campus }: ProductMetricsQuery,
  today: string,
  counted: CountedPeriods,
  seasons: readonly StoredSeason[],
): ReportPlan {
  const countingSince = firstCountedDay(counted);
  if (countingSince === null) return { countingSince, ...EMPTY };
  const lastDay = lastEndedDay(today, counted, countingSince);
  const spans = range === 'SEASON' ? seasonSpans(seasons, lastDay) : recentSpans(range, lastDay);
  if (spans === null) return { countingSince, ...EMPTY };

  const startsOn = later(spans.days.startsOn, countingSince);
  const days = startsOn <= spans.days.endsOn ? { startsOn, endsOn: spans.days.endsOn } : null;
  const weeks = days === null ? [] : wholeWeeks(spans.firstWeek, days.endsOn, countingSince);
  return {
    countingSince,
    days,
    previousDays: spans.previousDays,
    weeks,
    previousSeasonWeeks: new Map(
      campus === undefined ? [] : sameWeeksOfSeasonBefore(weeks, campus, seasons),
    ),
  };
}

export function daysOf({ startsOn, endsOn }: DaySpan): string[] {
  const days: string[] = [];
  for (let day = startsOn; day <= endsOn; day = addDays(day, 1)) days.push(day);
  return days;
}

/**
 * The visits and the signups of a day are counted apart and one of them can be missing. A sum over days has the days with
 * both only, so its two sides are always of the same days.
 */
export function isWholeDay(day: string, { VISIT_DAY, DATABASE_DAY }: CountedPeriods): boolean {
  return VISIT_DAY.has(day) && DATABASE_DAY.has(day);
}

/** The ended days from one day on that could be counted. None before the first counted day. */
export function endedDaysSince(since: string, today: string, counted: CountedPeriods): string[] {
  const countingSince = firstCountedDay(counted);
  if (countingSince === null) return [];
  return daysOf({
    startsOn: later(since, countingSince),
    endsOn: lastEndedDay(today, counted, countingSince),
  });
}

function firstCountedDay(counted: CountedPeriods): string | null {
  let first: string | null = null;
  for (const days of Object.values(counted)) {
    for (const day of days) if (first === null || day < first) first = day;
  }
  return first;
}

/**
 * Yesterday, or the day before while the first hours of today have not counted yesterday yet: the report of a night is
 * then the one of the evening before, and not one with a day missing. In the night after the first day that is a day
 * before the counting, so there is no report yet.
 */
function lastEndedDay(
  today: string,
  { DATABASE_DAY }: CountedPeriods,
  countingSince: string,
): string {
  const yesterday = addDays(today, -1);
  const dayBefore = addDays(today, -2);
  const waits = DATABASE_DAY.has(dayBefore) || dayBefore < countingSince;
  return !DATABASE_DAY.has(yesterday) && waits ? dayBefore : yesterday;
}

interface RangeSpans {
  readonly days: DaySpan;
  readonly previousDays: DaySpan | null;
  /** The Monday the weeks start from. */
  readonly firstWeek: string;
}

function recentSpans(range: Exclude<ProductMetricsRange, 'SEASON'>, lastDay: string): RangeSpans {
  const weeks = WEEKS_OF_RANGE[range];
  const startsOn = addDays(lastDay, 1 - 7 * weeks);
  return {
    days: { startsOn, endsOn: lastDay },
    previousDays: { startsOn: addDays(startsOn, -7 * weeks), endsOn: addDays(startsOn, -1) },
    // A week that is still running is not among them, so the first one can start before the first day.
    firstWeek: addDays(weekStartOf(addDays(lastDay, 1)), -7 * weeks),
  };
}

/** The season under way, or the last one: each campus has its own dates, so it runs from the first start to the last end. */
function seasonSpans(seasons: readonly StoredSeason[], lastDay: string): RangeSpans | null {
  const terms = new Map<string, DaySpan>();
  for (const { academicYear, semester, matchingStartsOn, endsOn } of seasons) {
    const key = `${academicYear}-${semester}`;
    const term = terms.get(key);
    terms.set(key, {
      startsOn: term && term.startsOn < matchingStartsOn ? term.startsOn : matchingStartsOn,
      endsOn: term ? later(term.endsOn, endsOn) : endsOn,
    });
  }
  const [season, before] = [...terms.values()]
    .filter(({ startsOn }) => startsOn <= lastDay)
    .sort((left, right) => (left.startsOn < right.startsOn ? 1 : -1));
  if (season === undefined) return null;
  const days = {
    startsOn: season.startsOn,
    endsOn: season.endsOn < lastDay ? season.endsOn : lastDay,
  };
  return {
    days,
    previousDays: before
      ? {
          startsOn: before.startsOn,
          endsOn: addDays(before.startsOn, daysOf(days).length - 1),
        }
      : null,
    firstWeek: weekStartOf(season.startsOn),
  };
}

function wholeWeeks(firstWeek: string, lastDay: string, countingSince: string): string[] {
  const weeks: string[] = [];
  const first = later(firstWeek, weekStartOf(addDays(countingSince, 6)));
  for (let week = first; addDays(week, 6) <= lastDay; week = addDays(week, 7)) weeks.push(week);
  return weeks;
}

/** The week with the same number, counted from the week the matching of its season started. */
function sameWeeksOfSeasonBefore(
  weeks: readonly string[],
  campus: Campus,
  seasons: readonly StoredSeason[],
): [string, string][] {
  const ofCampus = seasons
    .filter((season) => season.campus === campus)
    .map(({ matchingStartsOn, endsOn }) => ({ firstWeek: weekStartOf(matchingStartsOn), endsOn }))
    .sort((left, right) => (left.firstWeek < right.firstWeek ? 1 : -1));
  return weeks.flatMap((week): [string, string][] => {
    const index = ofCampus.findIndex(({ firstWeek }) => firstWeek <= week);
    const season = ofCampus[index];
    const before = ofCampus[index + 1];
    if (season === undefined || before === undefined || week > season.endsOn) return [];
    const same = addDays(before.firstWeek, 7 * weeksAfter(season.firstWeek, week));
    return same <= before.endsOn && same < season.firstWeek ? [[week, same]] : [];
  });
}

function later(left: string, right: string): string {
  return left > right ? left : right;
}
