import type {
  EnforcementNotice,
  EnforcementNoticeListResponse,
  ReportListItem,
  ReportListResponse,
  SafetyRecordSummary,
} from '@repo/safety-contract';
import { toMeasureRow, toReportRow } from './safetyAnswers';
import type { EndedRecord } from './safetyRows';

/** The line of the records outside any season; the same word as the lists' `seasonScope` filter. */
export const OUTSIDE_SEASON = 'OUTSIDE_SEASON';

/** How many records a season's line shows at a time. */
export const SEASON_PAGE = 20;

export type SeasonLine = {
  /** A season's id, or OUTSIDE_SEASON. */
  readonly key: string;
  readonly label: string | null;
  readonly reportCount: number;
  readonly measureCount: number;
};

/** The lines of GET /api/records/summary that hold a record: the seasons as the service orders them, then the rest. */
export function toSeasonLines({ seasons, outsideSeason }: SafetyRecordSummary): SeasonLine[] {
  return [
    ...seasons.map((season) => ({
      key: season.seasonId,
      label: season.seasonLabel,
      reportCount: season.reportCount,
      measureCount: season.enforcementCount,
    })),
    {
      key: OUTSIDE_SEASON,
      label: null,
      reportCount: outsideSeason.reportCount,
      measureCount: outsideSeason.enforcementCount,
    },
  ].filter(({ reportCount, measureCount }) => reportCount + measureCount > 0);
}

/** What was read of one season's two lists, each newest first. */
export type SeasonPages = {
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

function merge({ reports, measures }: SeasonPages) {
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
export function nextToRead(pages: SeasonPages, count: number): keyof SeasonPages | null {
  const { listed, edges } = merge(pages);
  if (listed.length >= count) return null;
  const [first] = edges.sort(compare);
  if (!first) return null;
  return first.kind === 'report' ? 'reports' : 'measures';
}

/** The first `count` ended records of a season, both kinds in one order. */
export function toRecordRows(
  pages: SeasonPages,
  count: number,
  now: Date,
): { readonly rows: readonly EndedRecord[]; readonly hasMore: boolean } {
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
