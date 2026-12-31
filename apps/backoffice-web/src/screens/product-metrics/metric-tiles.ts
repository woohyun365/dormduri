import {
  addDays,
  productMetricRate,
  weekStartOf,
  type ProductMetricsResponse,
} from '@repo/product-metrics-contract';
import {
  count,
  countOrNot,
  difference,
  fullDay,
  daySpan,
  METRIC_TEXT,
  monthDay,
  NONE_YET,
  percent,
  type MemberShare,
} from './metric-text';

export type Tile = {
  readonly label: string;
  readonly value: string;
  readonly note: string;
  readonly trend: readonly (number | null)[];
};

/** A cohort is read four weeks after its week, once that week has ended. */
const DAYS_UNTIL_STAYED = 35;

const RANGE_BEFORE = {
  FOUR_WEEKS: '앞 4주',
  TWELVE_WEEKS: '앞 12주',
  SEASON: '앞 시즌',
} as const;

/** What the page covers, under its title, and how many of its days no sum has. */
export function coverageText({ countingSince, days, range }: ProductMetricsResponse): string {
  if (countingSince === null) return '아직 센 날이 없습니다.';
  if (days !== null) {
    const span = daySpan(days.startsOn, days.endsOn);
    return days.daysNotCounted > 0 ? `${span}. ${leftOutText(days.daysNotCounted)}` : span;
  }
  // No season has started its matching, or the last one had ended before the counting began.
  return range === 'SEASON'
    ? '이번 시즌은 아직 센 날이 없습니다.'
    : `${fullDay(countingSince)}부터 셉니다.`;
}

export const leftOutText = (days: number) => `세지 않은 ${days}일은 합계에서 뺐습니다.`;

/** True when the range has days and none of them was counted, so its sums are no zeros. */
export function nothingCounted({ days }: ProductMetricsResponse): boolean {
  return days !== null && addDays(days.startsOn, days.daysNotCounted) > days.endsOn;
}

/** Why there is no number yet. */
export function waitingText({ countingSince, days, range }: ProductMetricsResponse): string {
  return range === 'SEASON' && countingSince !== null && days === null
    ? '아직 센 날 없음'
    : '첫 주를 세는 중';
}

/** The four numbers at the top of the page. */
export function tilesOf(report: ProductMetricsResponse): readonly Tile[] {
  const { steps, previousSteps, weeks, campus } = report;
  const sum = (value: number, unit: string) =>
    countOrNot(nothingCounted(report) ? null : value, unit);
  // A campus changes the members only; these two stay the sums of all campuses.
  const every = campus === null ? '' : ' · 전체 캠퍼스';
  return [
    {
      label: `${METRIC_TEXT.visited.name}${every}`,
      value: sum(steps.visited, '번'),
      note: sumNote(report, steps.visited, previousSteps.visited, '번'),
      trend: weeks.map(({ visited }) => visited),
    },
    {
      label: `가입${every}`,
      value: sum(steps.signedUp, '명'),
      note: sumNote(report, steps.signedUp, previousSteps.signedUp, '명'),
      trend: weeks.map(({ signedUp }) => signedUp),
    },
    activeTile(report),
    stayedTile(report),
  ];
}

function sumNote(
  report: ProductMetricsResponse,
  now: number,
  before: number | null,
  unit: string,
): string {
  if (report.days === null) return waitingText(report);
  if (nothingCounted(report)) return '센 날 없음';
  const { daysNotCounted } = report.days;
  if (daysNotCounted > 0) return `세지 않은 ${daysNotCounted}일을 뺀 합`;
  return before === null
    ? '앞 기간 없음'
    : difference(now, before, unit, RANGE_BEFORE[report.range]);
}

function activeTile(report: ProductMetricsResponse): Tile {
  const { weeks, range } = report;
  const [last, before] = [weeks.at(-1), weeks.at(-2)];
  return {
    // The last week of a season can be long ago.
    label: range === 'SEASON' ? '마지막 주 활성 회원' : '지난주 활성 회원',
    value: last ? countOrNot(last.active, '명') : NONE_YET,
    note: last ? weekBefore(last.active, before?.active) : waitingText(report),
    trend: weeks.map(({ active }) => active),
  };
}

function weekBefore(now: number | null, before: number | null | undefined): string {
  if (before === undefined) return '앞주 없음';
  if (before === null) return '그 앞주는 세지 않음';
  return now === null ? `그 앞주 ${count(before, '명')}` : difference(now, before, '명', '그 앞주');
}

function stayedTile(report: ProductMetricsResponse): Tile {
  const shares = report.weeks.map(({ stayedAfterFourWeeks }) => stayedAfterFourWeeks);
  const { initial, stayed } = shares.reduce<MemberShare>(
    (sum, share) => ({
      initial: sum.initial + (share?.initial ?? 0),
      stayed: sum.stayed + (share?.stayed ?? 0),
    }),
    { initial: 0, stayed: 0 },
  );
  const tile = {
    label: '4주 뒤 남은 회원',
    trend: shares.map((share) =>
      share === null ? null : productMetricRate({ part: share.stayed, base: share.initial }),
    ),
  };
  if (initial === 0) return { ...tile, value: NONE_YET, note: firstStayedText(report) };
  const rate = percent(stayed, initial);
  if (rate === null) {
    const all = count(initial, '명');
    return {
      ...tile,
      value: count(stayed, '명'),
      note: stayed > initial ? `가입 때 ${all}` : `가입한 ${all} 중`,
    };
  }
  return { ...tile, value: rate, note: `${count(initial, '명')} 중 ${count(stayed, '명')}` };
}

/** The day the first of these numbers can be read, or why there is none after it. */
function firstStayedText(report: ProductMetricsResponse): string {
  const { countingSince, days, weeks } = report;
  if (countingSince === null || days === null || weeks.length === 0) return waitingText(report);
  const monday = weekStartOf(countingSince);
  const firstWholeWeek = monday === countingSince ? monday : addDays(monday, 7);
  const readable = addDays(firstWholeWeek, DAYS_UNTIL_STAYED);
  return readable > days.endsOn ? `${monthDay(readable)}부터` : '4주가 지난 가입 없음';
}
