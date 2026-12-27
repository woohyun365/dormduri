import { z } from 'zod';
import { isoDateTimeStringSchema } from '../date/primitives.js';
import {
  globalNoticeBodySchema,
  globalNoticeCursorSchema,
  globalNoticeIdSchema,
  globalNoticePageInfoSchema,
  globalNoticeSummarySchema,
  globalNoticeTitleSchema,
  noticeSeveritySchema,
} from '../notices/contract.js';

/**
 * Backoffice notice API: drafts, publication and what members then read. Text limits are those of the member contract,
 * but a title is written shorter than one that is read.
 * A write to a notice that changed since the operator read it, or that its state does not allow (publish a withdrawn
 * notice, discard a published one), is refused with the backoffice error code `conflict`; the screen reads it again.
 */
export const backofficeNoticeStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'WITHDRAWN']);

const revisionSchema = z.number().int().min(1);

const noticeSettingsShape = {
  title: globalNoticeTitleSchema,
  summary: globalNoticeSummarySchema,
  severity: noticeSeveritySchema,
  /** When members stop seeing the notice; null keeps it until it is withdrawn. */
  expiresAt: isoDateTimeStringSchema.nullable(),
  maintenanceStartsAt: isoDateTimeStringSchema.nullable(),
  maintenanceEndsAt: isoDateTimeStringSchema.nullable(),
};
/** The longest title an operator writes (notification-inbox NI-R10). An older, longer one is still read whole. */
export const NOTICE_TITLE_MAX_LENGTH = 50;
const contentRequestShape = {
  ...noticeSettingsShape,
  title: z.string().trim().min(1).max(NOTICE_TITLE_MAX_LENGTH),
  body: globalNoticeBodySchema,
};
/** The planned start. A draft with one is still a draft: only a publish request shows a notice. */
const plannedStartShape = { publishedAt: isoDateTimeStringSchema.nullable() };

interface NoticeTimes {
  severity: z.infer<typeof noticeSeveritySchema>;
  publishedAt?: string | null;
  expiresAt: string | null;
  maintenanceStartsAt: string | null;
  maintenanceEndsAt: string | null;
}

// Times may carry different offsets, so they are compared as instants, not as text.
const isBefore = (start: string, end: string) => Date.parse(start) < Date.parse(end);

function checkNoticeTimes(notice: NoticeTimes, context: z.RefinementCtx): void {
  const { severity, publishedAt, expiresAt, maintenanceStartsAt, maintenanceEndsAt } = notice;
  if (publishedAt && expiresAt && !isBefore(publishedAt, expiresAt)) {
    context.addIssue({
      code: 'custom',
      path: ['expiresAt'],
      message: 'a notice ends after it starts',
    });
  }
  if (severity !== 'MAINTENANCE') {
    if (maintenanceStartsAt !== null || maintenanceEndsAt !== null) {
      context.addIssue({
        code: 'custom',
        path: ['maintenanceStartsAt'],
        message: 'only a maintenance notice has maintenance times',
      });
    }
    return;
  }
  if (
    maintenanceStartsAt === null ||
    maintenanceEndsAt === null ||
    !isBefore(maintenanceStartsAt, maintenanceEndsAt)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['maintenanceEndsAt'],
      message: 'a maintenance notice has a start and a later end',
    });
  }
}

/** Creates a draft. */
export const backofficeNoticeDraftCreateRequestSchema = z
  .strictObject({ ...contentRequestShape, ...plannedStartShape })
  .superRefine(checkNoticeTimes);
/** Replaces the whole draft. */
export const backofficeNoticeDraftUpdateRequestSchema = z
  .strictObject({ ...contentRequestShape, ...plannedStartShape, revision: revisionSchema })
  .superRefine(checkNoticeTimes);
/**
 * Replaces the content of a published or scheduled notice. The start stays: to move the start of a scheduled notice the
 * operator cancels the schedule and publishes again.
 */
export const backofficeNoticePublishedUpdateRequestSchema = z
  .strictObject({ ...contentRequestShape, revision: revisionSchema })
  .superRefine(checkNoticeTimes);
/** Publishes the draft at this revision: now when `publishedAt` is null, at that time when it is ahead. */
export const backofficeNoticePublishRequestSchema = z.strictObject({
  revision: revisionSchema,
  ...plannedStartShape,
});
/** Discards a draft, cancels a schedule or withdraws a published notice; the route says which. */
export const backofficeNoticeRevisionRequestSchema = z.strictObject({ revision: revisionSchema });

export const backofficeNoticeListQuerySchema = z.strictObject({
  status: backofficeNoticeStatusSchema.optional(),
  severity: noticeSeveritySchema.optional(),
  cursor: globalNoticeCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** A notice without its body. A scheduled notice is `PUBLISHED` with a start ahead. */
export const backofficeNoticeSchema = z.strictObject({
  id: globalNoticeIdSchema,
  ...noticeSettingsShape,
  status: backofficeNoticeStatusSchema,
  revision: revisionSchema,
  publishedAt: isoDateTimeStringSchema.nullable(),
  withdrawnAt: isoDateTimeStringSchema.nullable(),
  /** Operator display names; null on a notice no operator wrote. */
  createdByName: z.string().min(1).max(80).nullable(),
  updatedByName: z.string().min(1).max(80).nullable(),
  createdAt: isoDateTimeStringSchema,
  updatedAt: isoDateTimeStringSchema,
});
export const backofficeNoticeListResponseSchema = z.strictObject({
  items: z.array(backofficeNoticeSchema),
  pageInfo: globalNoticePageInfoSchema,
});
/** One notice with its body; also the answer to every write but a discard. */
export const backofficeNoticeDetailResponseSchema = z.strictObject({
  notice: backofficeNoticeSchema.extend({ body: globalNoticeBodySchema }),
});

export type BackofficeNoticeStatus = z.infer<typeof backofficeNoticeStatusSchema>;
export type BackofficeNoticeDraftCreateRequest = z.infer<
  typeof backofficeNoticeDraftCreateRequestSchema
>;
export type BackofficeNoticeDraftUpdateRequest = z.infer<
  typeof backofficeNoticeDraftUpdateRequestSchema
>;
export type BackofficeNoticePublishedUpdateRequest = z.infer<
  typeof backofficeNoticePublishedUpdateRequestSchema
>;
export type BackofficeNoticePublishRequest = z.infer<typeof backofficeNoticePublishRequestSchema>;
export type BackofficeNoticeRevisionRequest = z.infer<typeof backofficeNoticeRevisionRequestSchema>;
export type BackofficeNoticeListQuery = z.infer<typeof backofficeNoticeListQuerySchema>;
export type BackofficeNotice = z.infer<typeof backofficeNoticeSchema>;
export type BackofficeNoticeListResponse = z.infer<typeof backofficeNoticeListResponseSchema>;
export type BackofficeNoticeDetailResponse = z.infer<typeof backofficeNoticeDetailResponseSchema>;
