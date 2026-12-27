import type { LocalDateString } from '@repo/shared/date';
import { endOfMonthDate } from '#platform/time/kst-date.js';

/** A period with fewer answers than this is not shown, so it takes the answers of later months too (DR-R28). */
export const MIN_ANSWERS_PER_PERIOD = 10;

export interface LatestFeedbackPeriod {
  readonly endsOn: LocalDateString;
  readonly answers: number;
}

/**
 * Which period an answer of `today` (Korea time) counts in: the latest one while it runs, the latest one made longer
 * when it ended with too few answers, or a new one of this month. A period that ended with enough answers never changes
 * again, so two views of it cannot be compared to learn what a few members answered.
 */
export function resolveFeedbackPeriod(
  today: LocalDateString,
  latest: LatestFeedbackPeriod | null,
):
  | { readonly kind: 'current' }
  | { readonly kind: 'extend'; readonly endsOn: LocalDateString }
  | { readonly kind: 'new'; readonly startsOn: LocalDateString; readonly endsOn: LocalDateString } {
  if (latest && latest.endsOn >= today) {
    return { kind: 'current' };
  }
  const [year, month] = today.split('-').map(Number) as [number, number];
  const endsOn = endOfMonthDate(year, month);
  if (latest && latest.answers < MIN_ANSWERS_PER_PERIOD) {
    return { kind: 'extend', endsOn };
  }
  return { kind: 'new', startsOn: `${today.slice(0, 7)}-01`, endsOn };
}
