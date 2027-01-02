import type {
  EnforcementNotice,
  EnforcementNoticeListResponse,
  ReportListItem,
  ReportListResponse,
} from '@repo/safety-contract';
import { toMeasureRow, toReportRow } from './safetyAnswers';
import type { RecordEntry } from './safetyRows';

/** How many ended records the page shows at a time. */
export const RECORD_PAGE = 20;

/** What was read of the two lists of ended records, each newest first. */
export type RecordPages = {
  readonly reports: Pick<ReportListResponse, 'items' | 'pageInfo'>;
  readonly measures: Pick<EnforcementNoticeListResponse, 'items' | 'pageInfo'>;
};

type Entry =
  | { readonly kind: 'report'; readonly at: number; readonly item: ReportListItem }
  | { readonly kind: 'measure'; readonly at: number; readonly item: EnforcementNotice };

// Newest first; of one moment, the reports come before the measures.
function compare(a: Entry, b: Entry): number {
  if (a.at !== b.at) return b.at - a.at;
  if (a.kind === b.kind) return 0;
  return a.kind === 'report' ? -1 : 1;
}

function merge({ reports, measures }: RecordPages) {
  const reportEntries = reports.items.map((item): Entry => ({
    kind: 'report',
    at: Date.parse(item.receivedAt),
    item,
  }));
  const measureEntries = measures.items.map((item): Entry => ({
    kind: 'measure',
    at: Date.parse(item.createdAt),
    item,
  }));
  // The last row read of a list that goes on: its next rows come right after it.
  const edges = [
    reports.pageInfo.nextCursor === null ? undefined : reportEntries.at(-1),
    measures.pageInfo.nextCursor === null ? undefined : measureEntries.at(-1),
  ].filter((edge) => edge !== undefined);
  // A row of the other list past such an edge waits, or a row read later would have to go above it.
  const listed = [...reportEntries, ...measureEntries]
    .filter((entry) => edges.every((edge) => edge.kind === entry.kind || compare(entry, edge) < 0))
    .sort(compare);
  return { listed, edges };
}

/** The list to read on before `count` records can be shown; null when there are enough or none is left. */
export function nextToRead(pages: RecordPages, count: number): keyof RecordPages | null {
  const { listed, edges } = merge(pages);
  if (listed.length >= count) return null;
  const [first] = edges.sort(compare);
  if (!first) return null;
  return first.kind === 'report' ? 'reports' : 'measures';
}

/** The first `count` ended records, both kinds in one order. */
export function toRecordRows(
  pages: RecordPages,
  count: number,
  now: Date,
): { readonly rows: readonly RecordEntry[]; readonly hasMore: boolean } {
  const { listed, edges } = merge(pages);
  return {
    rows: listed
      .slice(0, count)
      .map((entry) =>
        entry.kind === 'report'
          ? { kind: 'report', row: toReportRow(entry.item, now) }
          : { kind: 'measure', row: toMeasureRow(entry.item, now) },
      ),
    hasMore: listed.length > count || edges.length > 0,
  };
}
