import { addMs, HOUR_MS, type Clock } from '#platform/time/clock.js';

/** Korea keeps UTC+9 all year. */
const KOREA_OFFSET_MS = 9 * HOUR_MS;

/** The calendar day in Korea now, as `YYYY-MM-DD`. The sums are stored by it, and today is in none of them yet. */
export function koreanToday(clock: Clock): string {
  return addMs(clock.now(), KOREA_OFFSET_MS).toISOString().slice(0, 10);
}
