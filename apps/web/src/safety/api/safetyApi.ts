import {
  enforcementNoticeDetailResponseSchema,
  enforcementNoticeListResponseSchema,
  reportDetailResponseSchema,
  reportListResponseSchema,
  safetyRecordYearsSchema,
  type EnforcementNotice,
  type EnforcementNoticeDetail,
  type EnforcementNoticeDetailResponse,
  type ReportDetailResponse,
} from '@repo/safety-contract';
import {
  blockListResponseSchema,
  deleteBlockResponseSchema,
  type BlockListResponse,
  type DeleteBlockResponse,
} from '@repo/shared/social-safety/block';
import { signedInRequest, type AccountResult } from '@/auth/api';
import {
  leadingRestriction,
  nextToRead,
  RECORD_PAGE,
  type RecordFilter,
  type RecordPages,
} from '@/screens/safety';
import type { RecordsRead } from '../recordsRead';

const REPORTS = '/api/reports';
const MEASURES = '/api/enforcements';
const BLOCKS = '/api/blocks';
/** The most a list answers at once. */
const LARGEST_PAGE = 50;

const queryOf = (query: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(query).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, String(value)]],
    ),
  ).toString();

const readReports = (query: string, signal?: AbortSignal) =>
  signedInRequest(`${REPORTS}?${query}`, reportListResponseSchema, { signal });
const readMeasures = (query: string, signal?: AbortSignal) =>
  signedInRequest(`${MEASURES}?${query}`, enforcementNoticeListResponseSchema, { signal });

type Page<T> = {
  readonly items: readonly T[];
  readonly pageInfo: { readonly nextCursor: string | null };
};

// A list to its end: what is still going on is short, and the page shows all of it.
async function readAll<T>(
  read: (cursor: string | undefined) => Promise<AccountResult<Page<T>>>,
): Promise<AccountResult<readonly T[]>> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const answer = await read(cursor);
    if (!answer.ok) return answer;
    items.push(...answer.data.items);
    cursor = answer.data.pageInfo.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return { ok: true, data: items };
}

type Year = number | undefined;

const readActiveMeasures = (signal?: AbortSignal, year?: Year) =>
  readAll((cursor) =>
    readMeasures(queryOf({ status: 'ACTIVE', year, cursor, limit: LARGEST_PAGE }), signal),
  );
const readOpenReports = (signal?: AbortSignal, year?: Year) =>
  readAll((cursor) =>
    readReports(queryOf({ progress: 'OPEN', year, cursor, limit: LARGEST_PAGE }), signal),
  );
const readEndedMeasures = (signal?: AbortSignal, year?: Year, cursor?: string) =>
  readMeasures(queryOf({ status: 'ENDED', year, cursor, limit: RECORD_PAGE }), signal);
const readEndedReports = (signal?: AbortSignal, year?: Year, cursor?: string) =>
  readReports(queryOf({ progress: 'RESOLVED', year, cursor, limit: RECORD_PAGE }), signal);

/** What a tab without this kind has of it, without asking. */
const noRows = { ok: true as const, data: [] };
const noPage = {
  ok: true as const,
  data: { items: [], pageInfo: { hasNextPage: false, nextCursor: null } },
};

const readMeasure = (id: string, signal?: AbortSignal) =>
  signedInRequest(`${MEASURES}/${encodeURIComponent(id)}`, enforcementNoticeDetailResponseSchema, {
    signal,
  });

// Reads the two lists of ended records on until `count` of them can be shown in one order, or both are at their end. A list
// the tab leaves out is at its end.
async function readEndedTo(
  from: RecordPages,
  count: number,
  year: Year,
  signal?: AbortSignal,
): Promise<AccountResult<RecordPages>> {
  let pages = from;
  for (;;) {
    const list = nextToRead(pages, count);
    if (list === null) return { ok: true, data: pages };
    const cursor = pages[list].pageInfo.nextCursor ?? undefined;
    if (list === 'reports') {
      const answer = await readEndedReports(signal, year, cursor);
      if (!answer.ok) return answer;
      const { items, pageInfo } = answer.data;
      pages = { ...pages, reports: { items: [...pages.reports.items, ...items], pageInfo } };
    } else {
      const answer = await readEndedMeasures(signal, year, cursor);
      if (!answer.ok) return answer;
      const { items, pageInfo } = answer.data;
      pages = { ...pages, measures: { items: [...pages.measures.items, ...items], pageInfo } };
    }
  }
}

/** The restriction's page: its measure (none when the service has none in force) and every measure in force. */
export type RestrictionRead = {
  readonly notice: EnforcementNoticeDetail | null;
  readonly measures: readonly EnforcementNotice[];
};

// The safety pages' calls through the BFF: the member's reports, the measures on them and their blocks.
export const safetyApi = {
  /** The records of one tab and year: what is still going on, and the newest `count` that have ended. */
  records: async (
    filter: RecordFilter,
    count: number,
    signal?: AbortSignal,
  ): Promise<AccountResult<RecordsRead>> => {
    const year = filter.year ?? undefined;
    const ofReports = filter.kind !== 'measures';
    const ofMeasures = filter.kind !== 'reports';
    const [measures, reports, endedMeasures, endedReports, years] = await Promise.all([
      ofMeasures ? readActiveMeasures(signal, year) : noRows,
      ofReports ? readOpenReports(signal, year) : noRows,
      ofMeasures ? readEndedMeasures(signal, year) : noPage,
      ofReports ? readEndedReports(signal, year) : noPage,
      signedInRequest('/api/records/years', safetyRecordYearsSchema, { signal }),
    ]);
    if (!measures.ok) return measures;
    if (!reports.ok) return reports;
    if (!endedMeasures.ok) return endedMeasures;
    if (!endedReports.ok) return endedReports;
    if (!years.ok) return years;
    const first: RecordPages = { reports: endedReports.data, measures: endedMeasures.data };
    const ended = await readEndedTo(first, count, year, signal);
    if (!ended.ok) return ended;
    return {
      ok: true,
      data: {
        filter,
        years: years.data.years,
        measures: measures.data,
        reports: reports.data,
        ended: ended.data,
        shown: count,
      },
    };
  },

  /** The ended records read on from `from` until `count` of them can be shown. */
  moreEnded: (
    { year }: RecordFilter,
    from: RecordPages,
    count: number,
  ): Promise<AccountResult<RecordPages>> => readEndedTo(from, count, year ?? undefined),

  report: (id: string, signal?: AbortSignal): Promise<AccountResult<ReportDetailResponse>> =>
    signedInRequest(`${REPORTS}/${encodeURIComponent(id)}`, reportDetailResponseSchema, {
      signal,
    }),

  measure: (
    id: string,
    signal?: AbortSignal,
  ): Promise<AccountResult<EnforcementNoticeDetailResponse>> => readMeasure(id, signal),

  /** The suspension or the ban that keeps the member out, with every measure in force. */
  restriction: async (signal?: AbortSignal): Promise<AccountResult<RestrictionRead>> => {
    const measures = await readActiveMeasures(signal);
    if (!measures.ok) return measures;
    const leading = leadingRestriction(measures.data);
    if (!leading) return { ok: true, data: { notice: null, measures: measures.data } };
    const detail = await readMeasure(leading.id, signal);
    if (!detail.ok) return detail;
    return { ok: true, data: { notice: detail.data.notice, measures: measures.data } };
  },

  /** The first twenty blocks, newest first. */
  blocks: (signal?: AbortSignal): Promise<AccountResult<BlockListResponse>> =>
    signedInRequest(BLOCKS, blockListResponseSchema, { signal }),

  moreBlocks: (cursor: string): Promise<AccountResult<BlockListResponse>> =>
    signedInRequest(`${BLOCKS}?${queryOf({ cursor })}`, blockListResponseSchema),

  unblock: (blockedUserId: string): Promise<AccountResult<DeleteBlockResponse>> =>
    signedInRequest(`${BLOCKS}/${encodeURIComponent(blockedUserId)}`, deleteBlockResponseSchema, {
      method: 'DELETE',
      body: {},
    }),
};
