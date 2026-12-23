const DAY_MS = 24 * 60 * 60 * 1000;
// Korea has no daylight saving time, so a Korea day always starts at 15:00 UTC of the day before.
const KOREA_OFFSET_MS = 9 * 60 * 60 * 1000;

/** The instants of a period of Korea dates (`YYYY-MM-DD`), both dates counted: from 00:00 of the first until 00:00 after the last. */
export function koreaPeriod(period: { readonly from: string; readonly to: string }): {
  readonly from: Date;
  readonly until: Date;
} {
  return {
    from: new Date(Date.parse(period.from) - KOREA_OFFSET_MS),
    until: new Date(Date.parse(period.to) - KOREA_OFFSET_MS + DAY_MS),
  };
}

/** 00:00 of the first of `days` Korea dates that end with the date of `now`. */
export function firstOfKoreaDays(now: Date, days: number): Date {
  const koreaTime = now.getTime() + KOREA_OFFSET_MS;
  const today = koreaTime - (koreaTime % DAY_MS);
  return new Date(today - (days - 1) * DAY_MS - KOREA_OFFSET_MS);
}
