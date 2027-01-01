// Times in Korean time, for the lists and messages of several features: a list row says how long ago while the day is not
// over, a message says the day and the minute. A year stands in front when it is not this year's: its last two digits in a
// list, where the line is short, and all of it on a page (Owner 2027-01-01).
const parts = { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' } as const;
const clock = { hour: 'numeric', minute: '2-digit' } as const;
const seoulYear = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric' });
const day = {
  thisYear: new Intl.DateTimeFormat('ko-KR', parts),
  otherYear: new Intl.DateTimeFormat('ko-KR', { ...parts, year: 'numeric' }),
  otherYearInList: new Intl.DateTimeFormat('ko-KR', { ...parts, year: '2-digit' }),
};
const dayAndClock = {
  thisYear: new Intl.DateTimeFormat('ko-KR', { ...parts, ...clock }),
  otherYear: new Intl.DateTimeFormat('ko-KR', { ...parts, ...clock, year: 'numeric' }),
};

const yearOf = (at: Date, now: Date) =>
  seoulYear.format(at) === seoulYear.format(now) ? 'thisYear' : 'otherYear';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** '12월 12일', '2025년 12월 12일'. */
export function formatDay(iso: string, now: Date): string {
  const at = new Date(iso);
  return day[yearOf(at, now)].format(at);
}

/** '12월 12일', '25년 12월 12일': a day on a row of a list. */
export function formatListDay(iso: string, now: Date): string {
  const at = new Date(iso);
  return yearOf(at, now) === 'thisYear' ? day.thisYear.format(at) : day.otherYearInList.format(at);
}

/**
 * The two days of a period. Within one year the year stands once, before the first day, and only when it is not this
 * year's; a period that goes over into another year has it on both.
 */
export function formatPeriod(
  from: string,
  until: string,
  now: Date,
  place: 'list' | 'page',
): { readonly start: string; readonly end: string } {
  const [start, end] = [new Date(from), new Date(until)];
  const withYear = place === 'list' ? day.otherYearInList : day.otherYear;
  if (yearOf(start, end) === 'otherYear')
    return { start: withYear.format(start), end: withYear.format(end) };
  const first = yearOf(start, now) === 'thisYear' ? day.thisYear : withYear;
  return { start: first.format(start), end: day.thisYear.format(end) };
}

/** '12월 12일 오후 3:10'. */
export function formatDayAndTime(iso: string, now: Date): string {
  const at = new Date(iso);
  return dayAndClock[yearOf(at, now)].format(at);
}

/** '2027년 1월 15일 오후 3:00', always with its year: when a restriction begins and ends. */
export function formatMoment(iso: string): string {
  return dayAndClock.otherYear.format(new Date(iso));
}

/** '방금', '12분 전', '3시간 전', and the day once 24 hours have passed. */
export function formatSince(iso: string, now: Date): string {
  const passed = now.getTime() - new Date(iso).getTime();
  if (passed < MINUTE_MS) return '방금';
  if (passed < HOUR_MS) return `${Math.floor(passed / MINUTE_MS)}분 전`;
  if (passed < 24 * HOUR_MS) return `${Math.floor(passed / HOUR_MS)}시간 전`;
  return formatListDay(iso, now);
}
