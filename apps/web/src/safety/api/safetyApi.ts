import {
  enforcementNoticeDetailResponseSchema,
  enforcementNoticeListResponseSchema,
  reportDetailResponseSchema,
  reportListResponseSchema,
  safetyRecordSummarySchema,
  type EnforcementNotice,
  type EnforcementNoticeDetail,
  type EnforcementNoticeDetailResponse,
  type EnforcementNoticeListResponse,
  type ReportDetailResponse,
  type ReportListItem,
  type ReportListResponse,
  type SafetyRecordSummary,
} from '@repo/safety-contract';
import {
  blockListResponseSchema,
  deleteBlockResponseSchema,
  type BlockListResponse,
  type DeleteBlockResponse,
} from '@repo/shared/social-safety/block';
import { signedInRequest, type AccountResult } from '@/auth/api';
import { leadingRestriction, OUTSIDE_SEASON, SEASON_PAGE } from '@/screens/safety';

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

const readActiveMeasures = (signal?: AbortSignal) =>
  readAll((cursor) =>
    readMeasures(queryOf({ status: 'ACTIVE', cursor, limit: LARGEST_PAGE }), signal),
  );

const readMeasure = (id: string, signal?: AbortSignal) =>
  signedInRequest(`${MEASURES}/${encodeURIComponent(id)}`, enforcementNoticeDetailResponseSchema, {
    signal,
  });

const seasonFilter = (season: string) =>
  season === OUTSIDE_SEASON ? { seasonScope: OUTSIDE_SEASON } : { seasonId: season };

/** The record page's first read: what is still going on, and how much each season holds. */
export type OpenRecords = {
  readonly measures: readonly EnforcementNotice[];
  readonly reports: readonly ReportListItem[];
  readonly summary: SafetyRecordSummary;
};

/** The restriction's page: its measure (none when the service has none in force) and every measure in force. */
export type RestrictionRead = {
  readonly notice: EnforcementNoticeDetail | null;
  readonly measures: readonly EnforcementNotice[];
};

// The safety pages' calls through the BFF: the member's reports, the measures on them and their blocks.
export const safetyApi = {
  openRecords: async (signal?: AbortSignal): Promise<AccountResult<OpenRecords>> => {
    const [measures, reports, summary] = await Promise.all([
      readActiveMeasures(signal),
      readAll((cursor) =>
        readReports(queryOf({ progress: 'OPEN', cursor, limit: LARGEST_PAGE }), signal),
      ),
      signedInRequest('/api/records/summary', safetyRecordSummarySchema, { signal }),
    ]);
    if (!measures.ok) return measures;
    if (!reports.ok) return reports;
    if (!summary.ok) return summary;
    return {
      ok: true,
      data: { measures: measures.data, reports: reports.data, summary: summary.data },
    };
  },

  /** The resolved reports of one season (or of none), newest first. */
  endedReports: (
    season: string,
    cursor?: string,
    signal?: AbortSignal,
  ): Promise<AccountResult<ReportListResponse>> =>
    readReports(
      queryOf({ progress: 'RESOLVED', ...seasonFilter(season), cursor, limit: SEASON_PAGE }),
      signal,
    ),

  /** The ended measures of one season (or of none), newest first. */
  endedMeasures: (
    season: string,
    cursor?: string,
    signal?: AbortSignal,
  ): Promise<AccountResult<EnforcementNoticeListResponse>> =>
    readMeasures(
      queryOf({ status: 'ENDED', ...seasonFilter(season), cursor, limit: SEASON_PAGE }),
      signal,
    ),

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
