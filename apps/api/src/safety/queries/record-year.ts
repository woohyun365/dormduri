import { formatKstDate, toKstStartMs } from '#platform/time/kst-date.js';

/** The instants of one year in Korean time. */
export function koreanYearRange(year: number): { gte: Date; lt: Date } {
  return { gte: startOfYear(year), lt: startOfYear(year + 1) };
}

/**
 * The years in Korean time that hold a record, latest first. `latestBefore` gives the time of the latest record before an
 * instant, or of the latest of all, so it is asked once for each year and once more.
 */
export async function findRecordYears(
  latestBefore: (before: Date | undefined) => Promise<Date | null>,
): Promise<number[]> {
  const years: number[] = [];
  let before: Date | undefined;
  for (;;) {
    const latest = await latestBefore(before);
    if (!latest) return years;
    const year = Number(formatKstDate(latest).slice(0, 4));
    years.push(year);
    before = startOfYear(year);
  }
}

/** The years of several kinds of records, each once. */
export function latestYearsFirst(years: readonly (readonly number[])[]): number[] {
  return [...new Set(years.flat())].sort((left, right) => right - left);
}

const startOfYear = (year: number) => new Date(toKstStartMs(`${year}-01-01`));
