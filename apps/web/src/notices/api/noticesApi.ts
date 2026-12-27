import {
  globalNoticeBannerResponseSchema,
  globalNoticeDetailResponseSchema,
  globalNoticeDismissalListResponseSchema,
  globalNoticeListResponseSchema,
  type GlobalNoticeDetailResponse,
  type GlobalNoticeDismissalListResponse,
  type GlobalNoticeListResponse,
  type GlobalNoticePreview,
  type NoticeSeverity,
} from '@repo/shared/notices';
import { signedInRequest, type AccountResult } from '@/auth/api';

const NOTICES = '/api/notices';
const DISMISSALS = `${NOTICES}/dismissals`;
const PAGE_SIZE = 20;

/** The pressing notices, and how far the service's clock was ahead of the device's when it answered. */
export type Banner = {
  readonly items: readonly GlobalNoticePreview[];
  readonly clockGapMs: number;
};

// A saved close answers 204 without a body, so there is nothing to check.
const noAnswer = { safeParse: () => ({ success: true, data: undefined }) as const };

// The notices' calls through the BFF. The list, a notice and the band's bundle are public; the closed ones are the
// member's own.
export const noticesApi = {
  /** Twenty notices, newest first. */
  list: (
    { severity, cursor }: { severity?: NoticeSeverity | null; cursor?: string },
    signal?: AbortSignal,
  ): Promise<AccountResult<GlobalNoticeListResponse>> => {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (cursor) query.set('cursor', cursor);
    if (severity) query.set('severity', severity);
    return signedInRequest(`${NOTICES}?${query}`, globalNoticeListResponseSchema, {
      signal,
      besideCheck: true,
    });
  },

  notice: (id: string, signal?: AbortSignal): Promise<AccountResult<GlobalNoticeDetailResponse>> =>
    signedInRequest(`${NOTICES}/${encodeURIComponent(id)}`, globalNoticeDetailResponseSchema, {
      signal,
      besideCheck: true,
    }),

  /** The band's bundle, or null when it cannot be read. Its end times are compared with the answer's own clock. */
  banner: async (signal?: AbortSignal): Promise<Banner | null> => {
    try {
      const response = await fetch(`${NOTICES}/banner`, { cache: 'no-store', signal });
      if (!response.ok) return null;
      const answer = globalNoticeBannerResponseSchema.safeParse(await response.json());
      const servedAt = Date.parse(response.headers.get('Date') ?? '');
      return answer.success
        ? {
            items: answer.data.items,
            clockGapMs: Number.isNaN(servedAt) ? 0 : servedAt - Date.now(),
          }
        : null;
    } catch {
      return null;
    }
  },

  closed: (signal?: AbortSignal): Promise<AccountResult<GlobalNoticeDismissalListResponse>> =>
    signedInRequest(DISMISSALS, globalNoticeDismissalListResponseSchema, { signal }),

  close: (noticeId: string, signal?: AbortSignal): Promise<AccountResult<undefined>> =>
    signedInRequest(DISMISSALS, noAnswer, { method: 'POST', body: { noticeId }, signal }),
};
