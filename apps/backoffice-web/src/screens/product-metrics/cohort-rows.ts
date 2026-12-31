import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { CAMPUS_NAMES, monthDay, percent, type MemberShare } from './metric-text';

/** A signup week is followed for longer; the page shows the weeks in which most members leave. */
const SIGNUP_WEEK_COLUMNS = 8;

export type CohortRow = {
  readonly key: string;
  readonly name: string;
  /** Null when no week of the cohort was counted. A season has the number of its last counted week. */
  readonly initial: number | null;
  /** One per column. Undefined is a week that has not ended, and a null share a week that was not counted. */
  readonly weeks: readonly (MemberShare | null | undefined)[];
};
export type CohortTable = {
  readonly first: string;
  readonly members: string;
  readonly columns: readonly string[];
  /** True when members still join a cohort after its first week, so each week is a share of its own number. */
  readonly grows: boolean;
  readonly rows: readonly CohortRow[];
};

type Weeks = ProductMetricsResponse['signupCohorts'][number]['weeks'];

const weeksLaterName = (weeksLater: number) =>
  weeksLater === 0 ? '시작 주' : `${weeksLater}주 뒤`;

function rowOf(key: string, name: string, weeks: Weeks, columns: readonly number[]): CohortRow {
  const shares = new Map(weeks.map(({ weeksLater, share }) => [weeksLater, share]));
  return {
    key,
    name,
    initial: weeks.findLast(({ share }) => share !== null)?.share?.initial ?? null,
    weeks: columns.map((weeksLater) => shares.get(weeksLater)),
  };
}

/** By signup week. The signup week itself is left out: everyone who signed up in it was there. */
export function signupWeekTable({ signupCohorts }: ProductMetricsResponse): CohortTable {
  const columns = Array.from({ length: SIGNUP_WEEK_COLUMNS }, (_, index) => index + 1);
  return {
    first: '가입한 주',
    members: '가입',
    columns: columns.map(weeksLaterName),
    grows: false,
    rows: signupCohorts.map(({ weekStartsOn, weeks }) =>
      rowOf(weekStartsOn, monthDay(weekStartsOn), weeks, columns),
    ),
  };
}

/** By season, from the week its matching started. Members register before it and while it runs. */
export function seasonTable({ seasonCohorts }: ProductMetricsResponse): CohortTable {
  const last = Math.max(
    0,
    ...seasonCohorts.flatMap(({ weeks }) => weeks.map(({ weeksLater }) => weeksLater)),
  );
  const columns = Array.from({ length: last + 1 }, (_, index) => index);
  return {
    first: '시즌',
    members: '등록',
    columns: columns.map(weeksLaterName),
    grows: true,
    rows: seasonCohorts.map(({ seasonId, seasonName, campus, weeks }) =>
      rowOf(seasonId, `${seasonName} · ${CAMPUS_NAMES[campus]}`, weeks, columns),
    ),
  };
}

/** How dark a cell is, and what the legend calls it. */
export const LEVELS = [
  { look: 'bg-chart-level-1 text-fg-neutral', name: '20% 미만' },
  { look: 'bg-chart-level-2 text-fg-neutral', name: '20~39%' },
  { look: 'bg-chart-level-3 text-fg-neutral', name: '40~59%' },
  { look: 'bg-chart-level-4 text-fg-on-brand', name: '60~79%' },
  { look: 'bg-chart-level-5 text-fg-on-brand', name: '80% 이상' },
] as const;

/** The look of a cell by the percent it shows, so 59.6% shown as 60% is in the step of 60%. Null when only counts show. */
export function levelOf({ stayed, initial }: MemberShare): string | null {
  const shown = percent(stayed, initial);
  if (shown === null) return null;
  return LEVELS[Math.min(Math.floor(Number.parseInt(shown, 10) / 20), LEVELS.length - 1)]!.look;
}
