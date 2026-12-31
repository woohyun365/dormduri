/** Korean calendar days as `YYYY-MM-DD`. A week starts on Monday. */

const DAY_MS = 86_400_000;

const dayNumber = (day: string) => {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time)) throw new RangeError('a day is written as YYYY-MM-DD');
  return time / DAY_MS;
};
const dayOf = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10);

export function addDays(day: string, days: number): string {
  return dayOf(dayNumber(day) + days);
}

/** The Monday of the week a day is in. */
export function weekStartOf(day: string): string {
  const number = dayNumber(day);
  // Day 0 (1970-01-01) is a Thursday.
  return dayOf(number - ((((number + 3) % 7) + 7) % 7));
}

/** How many weeks after the week of `from` the week of `day` is: 0 in the same week, negative before it. */
export function weeksAfter(from: string, day: string): number {
  return (dayNumber(weekStartOf(day)) - dayNumber(weekStartOf(from))) / 7;
}
