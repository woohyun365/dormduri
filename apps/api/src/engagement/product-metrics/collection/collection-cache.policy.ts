import { formatKstDate, toKstStartMs } from '#platform/time/kst-date.js';
import { addDays } from '@repo/product-metrics-contract';

const MOST_MS = 60_000;

/**
 * How long an answer read at `now` holds. A version comes into effect at midnight in Korea, so an answer never outlives
 * the day it was read on.
 */
export function collectionAnswerHoldsMs(now: Date): number {
  return Math.min(MOST_MS, toKstStartMs(addDays(formatKstDate(now), 1)) - now.getTime());
}
