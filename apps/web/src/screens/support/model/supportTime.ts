// The help center's times in Korean time: a list row says how long ago while the day is not over, a message and a wait
// say the day and the minute. A year stands in front when it is not this year's.
const parts = { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' } as const;
const clock = { hour: 'numeric', minute: '2-digit' } as const;
const seoulYear = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric' });
const day = {
  thisYear: new Intl.DateTimeFormat('ko-KR', parts),
  otherYear: new Intl.DateTimeFormat('ko-KR', { ...parts, year: 'numeric' }),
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

/** '12월 12일 오후 3:10'. */
export function formatDayAndTime(iso: string, now: Date): string {
  const at = new Date(iso);
  return dayAndClock[yearOf(at, now)].format(at);
}

/** '방금', '12분 전', '3시간 전', and the day once 24 hours have passed. */
export function formatSince(iso: string, now: Date): string {
  const passed = now.getTime() - new Date(iso).getTime();
  if (passed < MINUTE_MS) return '방금';
  if (passed < HOUR_MS) return `${Math.floor(passed / MINUTE_MS)}분 전`;
  if (passed < 24 * HOUR_MS) return `${Math.floor(passed / HOUR_MS)}시간 전`;
  return formatDay(iso, now);
}

/** The time a wait ends, rounded up to the minute so the shown time is never early. */
export function formatWaitEnd(iso: string, now: Date): string {
  const end = Math.ceil(new Date(iso).getTime() / MINUTE_MS) * MINUTE_MS;
  return formatDayAndTime(new Date(end).toISOString(), now);
}
