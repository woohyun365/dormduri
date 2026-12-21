import { z } from 'zod';
import { isoDateTimeStringSchema } from '../date/primitives.js';

export const noticeSeveritySchema = z.enum(['INFO', 'WARNING', 'CRITICAL', 'MAINTENANCE']);
export const NoticeSeverity = noticeSeveritySchema.enum;

export const globalNoticeIdSchema = z.string().trim().min(1).max(128);
export const globalNoticeTitleSchema = z.string().trim().min(1).max(120);
export const globalNoticeSummarySchema = z.string().trim().min(1).max(240);
export const globalNoticeBodySchema = z.string().trim().min(1).max(10_000);
const globalNoticeCursorSchema = z.string().trim().min(1).max(512);

/**
 * Web reads the season field and the maintenance times as optional, so it accepts the answers of an API that still sends
 * the season and of one that sends the times instead. The API sends the season until notices store maintenance times;
 * the season then leaves this contract and the times become required (null outside a maintenance notice).
 */
export const globalNoticePreviewSchema = z.strictObject({
  id: globalNoticeIdSchema,
  title: globalNoticeTitleSchema,
  summary: globalNoticeSummarySchema,
  severity: noticeSeveritySchema,
  publishedAt: isoDateTimeStringSchema,
  expiresAt: isoDateTimeStringSchema.nullable(),
  relatedSeasonId: z.string().min(1).nullable().optional(),
  maintenanceStartsAt: isoDateTimeStringSchema.nullable().optional(),
  maintenanceEndsAt: isoDateTimeStringSchema.nullable().optional(),
  createdAt: isoDateTimeStringSchema,
  updatedAt: isoDateTimeStringSchema,
});

export const globalNoticeSchema = globalNoticePreviewSchema.extend({
  body: globalNoticeBodySchema,
});

export const listGlobalNoticesQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(20).optional().default(3),
  cursor: globalNoticeCursorSchema.optional().nullable(),
  severity: noticeSeveritySchema.optional().nullable(),
  relatedSeasonId: z.string().trim().min(1).max(128).optional().nullable(),
});

export const globalNoticePageInfoSchema = z.strictObject({
  hasNextPage: z.boolean(),
  nextCursor: globalNoticeCursorSchema.nullable(),
});

export const globalNoticeListResponseSchema = z.strictObject({
  items: z.array(globalNoticePreviewSchema),
  pageInfo: globalNoticePageInfoSchema,
});

export const globalNoticeDetailResponseSchema = z.strictObject({
  notice: globalNoticeSchema,
});

/** The most notices the band and the notice window choose from. */
export const GLOBAL_NOTICE_BANNER_LIMIT = 20;

/** The visible notices a band or the notice window may show: every severity but INFO, without the body. */
export const globalNoticeBannerResponseSchema = z.strictObject({
  items: z
    .array(
      globalNoticePreviewSchema.refine((notice) => notice.severity !== 'INFO', {
        path: ['severity'],
        message: 'an INFO notice is shown in the list only',
      }),
    )
    .max(GLOBAL_NOTICE_BANNER_LIMIT),
});

/** The member closes one notice for good: it leaves the band and the window, not the list. */
export const createGlobalNoticeDismissalRequestSchema = z.strictObject({
  noticeId: globalNoticeIdSchema,
});

/** The visible notices the member closed. */
export const globalNoticeDismissalListResponseSchema = z.strictObject({
  noticeIds: z
    .array(globalNoticeIdSchema)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'each notice once' }),
});

export type NoticeSeverity = z.infer<typeof noticeSeveritySchema>;
export type GlobalNoticePreview = z.infer<typeof globalNoticePreviewSchema>;
export type GlobalNotice = z.infer<typeof globalNoticeSchema>;
export type ListGlobalNoticesQuery = z.infer<typeof listGlobalNoticesQuerySchema>;
export type GlobalNoticeListResponse = z.infer<typeof globalNoticeListResponseSchema>;
export type GlobalNoticeDetailResponse = z.infer<typeof globalNoticeDetailResponseSchema>;
export type GlobalNoticeBannerResponse = z.infer<typeof globalNoticeBannerResponseSchema>;
export type CreateGlobalNoticeDismissalRequest = z.infer<
  typeof createGlobalNoticeDismissalRequestSchema
>;
export type GlobalNoticeDismissalListResponse = z.infer<
  typeof globalNoticeDismissalListResponseSchema
>;
