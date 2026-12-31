import { addDays, weekStartOf } from '@repo/product-metrics-contract';
import { formatKstDate, toKstStartMs } from '#platform/time/kst-date.js';

/** What still arrives after a period ends, such as a signup source written late, arrives within this. */
export const SETTLE_MS = 60 * 60 * 1000;
/** Missed periods are counted this far back. Login records are kept for 90 days, so older weeks would come out short. */
const LOOK_BACK_DAYS = 12 * 7;

export interface ClosedPeriods {
  readonly days: ReadonlySet<string>;
  readonly weeks: ReadonlySet<string>;
}

/** From the start of a Korean day until the start of the day `days` later. */
export function spanOf(firstDay: string, days: number): { from: Date; until: Date } {
  return {
    from: new Date(toKstStartMs(firstDay)),
    until: new Date(toKstStartMs(addDays(firstDay, days))),
  };
}

/** The first day whose missed count is still made up. */
export function firstDayToClose(now: Date, countingSince: string): string {
  const oldest = addDays(formatKstDate(now), -LOOK_BACK_DAYS);
  return countingSince > oldest ? countingSince : oldest;
}

/**
 * The days and weeks that have ended and are not counted yet, the oldest first. A week is counted only as a whole, so
 * the week the counting starts in the middle of is left out.
 */
export function periodsToClose(
  now: Date,
  countingSince: string,
  closed: ClosedPeriods,
): { days: string[]; weeks: string[] } {
  const first = firstDayToClose(now, countingSince);
  const last = addDays(formatKstDate(new Date(now.getTime() - SETTLE_MS)), -1);
  const days: string[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) {
    if (!closed.days.has(day)) days.push(day);
  }
  const weeks: string[] = [];
  const firstMonday = weekStartOf(addDays(first, 6));
  for (let week = firstMonday; addDays(week, 6) <= last; week = addDays(week, 7)) {
    if (!closed.weeks.has(week)) weeks.push(week);
  }
  return { days, weeks };
}
