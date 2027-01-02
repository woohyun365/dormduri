import type { EnforcementNotice, ReportListItem } from '@repo/safety-contract';
import {
  toMeasureRow,
  toRecordRows,
  toReportRow,
  type RecordFilter,
  type RecordPages,
  type SafetyRecords,
} from '@/screens/safety';

/** The member's records of one tab and year as they were read: what is still going on, and what has ended so far down. */
export type RecordsRead = {
  readonly filter: RecordFilter;
  /** The years that hold a record of either kind, whatever the filter is. */
  readonly years: readonly number[];
  readonly measures: readonly EnforcementNotice[];
  readonly reports: readonly ReportListItem[];
  readonly ended: RecordPages;
  /** How many ended records the page shows. */
  readonly shown: number;
};

/** The records read again. Where more was shown since that read went out, what the page shows of the ended ones stays. */
export const joinRecords = (shown: RecordsRead, now: RecordsRead): RecordsRead =>
  now.shown < shown.shown ? { ...now, ended: shown.ended, shown: shown.shown } : now;

type List = { readonly items: readonly { readonly id: string }[]; readonly pageInfo: unknown };

// The rows read on go under the ones of now, which may have been read again meanwhile.
function under<T extends List>(now: T, on: T): T {
  const listed = new Set(now.items.map(({ id }) => id));
  return { ...on, items: [...now.items, ...on.items.filter(({ id }) => !listed.has(id))] };
}

/** The records with more ended ones, `ended` read on until `shown` of them can be shown. */
export const withMoreEnded = (
  read: RecordsRead,
  ended: RecordPages,
  shown: number,
): RecordsRead => ({
  ...read,
  ended: {
    reports: under(read.ended.reports, ended.reports),
    measures: under(read.ended.measures, ended.measures),
  },
  shown,
});

export function toSafetyRecords(read: RecordsRead, now: Date): SafetyRecords {
  const { filter, years, measures, reports, ended, shown } = read;
  // One that ended between the two reads is in both, and has ended.
  const over = new Set([...ended.measures.items, ...ended.reports.items].map(({ id }) => id));
  const goesOn = ({ id }: { readonly id: string }) => !over.has(id);
  return {
    filter,
    years,
    open: [
      ...measures
        .filter(goesOn)
        .map((measure) => ({ kind: 'measure', row: toMeasureRow(measure, now) }) as const),
      ...reports
        .filter(goesOn)
        .map((report) => ({ kind: 'report', row: toReportRow(report, now) }) as const),
    ],
    ended: toRecordRows(ended, shown, now),
  };
}
