const DAY_MS = 24 * 60 * 60 * 1_000;
// Korea has no daylight saving time.
const KOREA_OFFSET_MS = 9 * 60 * 60 * 1_000;

/** The Korea date of an instant, as Prisma reads and compares a date column: 00:00 UTC of that date. */
export function koreaDate(now: Date): Date {
  const koreaTime = now.getTime() + KOREA_OFFSET_MS;
  return new Date(koreaTime - (koreaTime % DAY_MS));
}

/** 00:00 in Korea after the last day of a date column's date. */
export function endOfKoreaDate(date: Date): Date {
  return new Date(date.getTime() + DAY_MS - KOREA_OFFSET_MS);
}
