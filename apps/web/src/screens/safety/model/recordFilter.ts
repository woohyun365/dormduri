/** What the tabs over the member's records show: both kinds, their reports, or the measures on them. */
export const recordKinds = ['all', 'reports', 'measures'] as const;
export type RecordKind = (typeof recordKinds)[number];

/** What the address of the records picks: a tab and a year in Korean time, or every year. */
export type RecordFilter = { readonly kind: RecordKind; readonly year: number | null };

export const everyRecord: RecordFilter = { kind: 'all', year: null };

// The years the list contract takes.
const yearPattern = /^2\d{3}$/u;

/** The filter of an address. What it does not know reads as no pick, as an address may be written by hand. */
export function toRecordFilter(query: {
  readonly get: (name: string) => string | null;
}): RecordFilter {
  const year = query.get('year') ?? '';
  return {
    kind: recordKinds.find((kind) => kind === query.get('kind')) ?? everyRecord.kind,
    year: yearPattern.test(year) ? Number(year) : null,
  };
}

/** An address of the records, the list or one of them, with what is picked: it stays through a reload and on the way back. */
export function recordAddress(path: string, { kind, year }: RecordFilter): string {
  const query = new URLSearchParams();
  if (kind !== everyRecord.kind) query.set('kind', kind);
  if (year !== null) query.set('year', String(year));
  return query.size === 0 ? path : `${path}?${query}`;
}

/**
 * The years to choose from, latest first; none while every record is of one year. A year picked by the address stays among
 * them also without a record, so that there is a way back from it.
 */
export function yearChoices(years: readonly number[], picked: number | null): readonly number[] {
  const all = picked === null || years.includes(picked) ? years : [...years, picked];
  return all.length < 2 && picked === null ? [] : [...all].sort((a, b) => b - a);
}
