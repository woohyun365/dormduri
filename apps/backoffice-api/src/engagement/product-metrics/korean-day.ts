import { addMs, HOUR_MS, type Clock } from '#platform/time/clock.js';

/** Korea keeps UTC+9 all year. */
const KOREA_OFFSET_MS = 9 * HOUR_MS;

/** The calendar day in Korea of a moment, as `YYYY-MM-DD`. The sums are stored by it. */
export function koreanDayOf(moment: Date): string {
  return addMs(moment, KOREA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Today in Korea. It has not ended, so no report has it yet. */
export function koreanToday(clock: Clock): string {
  return koreanDayOf(clock.now());
}
