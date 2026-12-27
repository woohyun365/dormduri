import { PRIVACY_REQUEST_DUE_DAYS } from '@repo/shared/backoffice';

const DAY_MS = 24 * 60 * 60 * 1_000;
/** Korea keeps UTC+9 all year. */
const KOREA_OFFSET_MS = 9 * 60 * 60 * 1_000;

/** Midnight in Korea that starts the day `days` after the day of `at`. */
function koreaDayStart(at: Date, days = 0): number {
  const day = Math.floor((at.getTime() + KOREA_OFFSET_MS) / DAY_MS);
  return (day + days) * DAY_MS - KOREA_OFFSET_MS;
}

/** The last moment of the tenth day after the day the request came in, Korea time (support-communication.md SC-R4). */
export function privacyRequestDueAt(createdAt: Date): Date {
  return new Date(koreaDayStart(createdAt, PRIVACY_REQUEST_DUE_DAYS + 1) - 1);
}

/**
 * Requests created before this are due within `days` Korea days of today, counting the ones already past their
 * deadline: the most urgent request never leaves the list.
 */
export function privacyRequestDueWithinBound(now: Date, days: number): Date {
  return new Date(koreaDayStart(now, days - PRIVACY_REQUEST_DUE_DAYS + 1));
}
