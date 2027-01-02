import { z } from 'zod';
import { memberAppealTicketSchema } from './appeal.js';
import { isoDateTimeStringSchema } from './date.js';
import { recordSeasonScopeSchema, refuseSeasonIdWithSeasonScope } from './season.js';
import { recordYearFilterSchema } from './year.js';

export const REPORT_DETAIL_MAX_LENGTH = 2_000;

export const reportReasonSchema = z.enum([
  'SEXUAL_HARASSMENT',
  'THREAT',
  'PERSONAL_INFO_EXPOSURE',
  'GENDER_IMPERSONATION',
  'FALSE_PROFILE',
  'SPAM_OR_AD',
  'HATE_OR_DISCRIMINATION',
  'OTHER',
]);

export const reportTargetTypeSchema = z.enum([
  'PROFILE',
  'MATCH_REQUEST',
  'CHAT_THREAD',
  'CHAT_MESSAGE',
  'SUPPORT_TICKET',
]);

export const reportRiskTierSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export const reportOptionalActionSchema = z.enum(['BLOCK_TARGET']);
export const reportOptionalActionResultStatusSchema = z.enum(['SUCCEEDED', 'FAILED', 'SKIPPED']);

// Member-facing report stage. RECEIVED is the stage before review (DB SUBMITTED); IN_REVIEW and RESOLVED are the
// review states of the report status model. A report the API has not started reviewing is RECEIVED.
export const reportMemberStatusSchema = z.enum(['RECEIVED', 'IN_REVIEW', 'RESOLVED']);
// Member-facing outcome of a resolved report. The operator resolution DISMISSED and NO_ACTION both read as NO_ACTION,
// so the member never sees DISMISSED or the action taken on the other member (incident-enforcement.md reporter notice).
export const reportMemberOutcomeSchema = z.enum(['ACTION_TAKEN', 'NO_ACTION']);
// Report list filter: OPEN is RECEIVED and IN_REVIEW, RESOLVED is RESOLVED.
export const reportProgressFilterSchema = z.enum(['OPEN', 'RESOLVED']);

export const createReportRequestSchema = z.strictObject({
  targetType: reportTargetTypeSchema,
  targetId: z.string().trim().min(1).max(128),
  reason: reportReasonSchema,
  detail: z.string().trim().max(REPORT_DETAIL_MAX_LENGTH).optional().nullable(),
  optionalAction: reportOptionalActionSchema.optional().nullable(),
  falseReportDisclaimerAccepted: z.literal(true),
});

export const reportOptionalActionResultSchema = z.strictObject({
  action: reportOptionalActionSchema,
  status: reportOptionalActionResultStatusSchema,
  code: z.string().trim().min(1).max(128).optional().nullable(),
});

export const reportReceiptSchema = z.strictObject({
  id: z.string().min(1),
  targetType: reportTargetTypeSchema,
  reason: reportReasonSchema,
  receivedAt: isoDateTimeStringSchema,
  status: z.literal('RECEIVED'),
});

export const createReportResponseSchema = z.strictObject({
  report: reportReceiptSchema,
  received: z.boolean(),
  optionalActionResult: reportOptionalActionResultSchema.optional().nullable(),
});

// What a client reads from the 429 answer to a report over the daily limit; the other fields of the API error body are
// dropped. retryAt is when the oldest counted report leaves the window.
export const reportRateLimitErrorSchema = z.object({
  code: z.literal('REPORT_RATE_LIMITED'),
  retryAt: isoDateTimeStringSchema,
});

const reportListCursorSchema = z.string().trim().min(1).max(512);
const seasonIdSchema = z.string().trim().min(1).max(128);

export const listReportsQuerySchema = z
  .strictObject({
    cursor: reportListCursorSchema.optional().nullable(),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
    progress: reportProgressFilterSchema.optional(),
    seasonId: seasonIdSchema.optional(),
    seasonScope: recordSeasonScopeSchema.optional(),
    year: recordYearFilterSchema.optional(),
  })
  .superRefine(refuseSeasonIdWithSeasonScope);

// Whom a report is about, as plain data: the nickname kept when it was made, or none, and whether that member has left. The
// words around it ('님', what stands in for a nickname) are the page's.
const reportTargetPersonShape = {
  targetNickname: z.string().trim().min(1).max(80).nullable(),
  targetWithdrawn: z.boolean(),
};

export const reportListItemSchema = z.strictObject({
  id: z.string().min(1),
  targetType: reportTargetTypeSchema,
  ...reportTargetPersonShape,
  reason: reportReasonSchema,
  receivedAt: isoDateTimeStringSchema,
  status: reportMemberStatusSchema,
  reviewStartedAt: isoDateTimeStringSchema.nullable(),
  closedAt: isoDateTimeStringSchema.nullable(),
  outcome: reportMemberOutcomeSchema.nullable(),
});

export const reportListResponseSchema = z.strictObject({
  items: z.array(reportListItemSchema),
  pageInfo: z.strictObject({
    hasNextPage: z.boolean(),
    nextCursor: reportListCursorSchema.nullable(),
  }),
});

// What the member sent with the report. The detail and the block result are the member's own submission.
export const reportSubmissionSchema = z.strictObject({
  detail: z.string().trim().max(REPORT_DETAIL_MAX_LENGTH).nullable(),
  optionalActionResult: reportOptionalActionResultSchema.nullable(),
  seasonId: seasonIdSchema.nullable(),
  seasonLabel: z.string().trim().min(1).max(80).nullable(),
});

// One report of the member (GET /api/reports/:reportId). It carries the stage, the stage times, the member outcome,
// the member's own submission and the member's latest appeal ticket that points at this report.
// It never carries the action type or period on the other member, the risk tier or operator notes.
export const reportDetailSchema = z.strictObject({
  id: z.string().min(1),
  targetType: reportTargetTypeSchema,
  ...reportTargetPersonShape,
  reason: reportReasonSchema,
  receivedAt: isoDateTimeStringSchema,
  status: reportMemberStatusSchema,
  reviewStartedAt: isoDateTimeStringSchema.nullable(),
  closedAt: isoDateTimeStringSchema.nullable(),
  outcome: reportMemberOutcomeSchema.nullable(),
  submission: reportSubmissionSchema,
  appeal: memberAppealTicketSchema.nullable(),
});

export const reportDetailResponseSchema = z.strictObject({
  report: reportDetailSchema,
});

export type ReportReason = z.infer<typeof reportReasonSchema>;
export type ReportTargetType = z.infer<typeof reportTargetTypeSchema>;
export type ReportRiskTier = z.infer<typeof reportRiskTierSchema>;
export type ReportOptionalAction = z.infer<typeof reportOptionalActionSchema>;
export type ReportOptionalActionResultStatus = z.infer<
  typeof reportOptionalActionResultStatusSchema
>;
export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;
export type ReportOptionalActionResult = z.infer<typeof reportOptionalActionResultSchema>;
export type ReportReceipt = z.infer<typeof reportReceiptSchema>;
export type CreateReportResponse = z.infer<typeof createReportResponseSchema>;
export type ReportRateLimitError = z.infer<typeof reportRateLimitErrorSchema>;
export type ListReportsQuery = z.infer<typeof listReportsQuerySchema>;
export type ReportListItem = z.infer<typeof reportListItemSchema>;
export type ReportTargetPerson = Pick<ReportListItem, 'targetNickname' | 'targetWithdrawn'>;
export type ReportListResponse = z.infer<typeof reportListResponseSchema>;
export type ReportMemberStatus = z.infer<typeof reportMemberStatusSchema>;
export type ReportMemberOutcome = z.infer<typeof reportMemberOutcomeSchema>;
export type ReportProgressFilter = z.infer<typeof reportProgressFilterSchema>;
export type ReportSubmission = z.infer<typeof reportSubmissionSchema>;
export type ReportDetail = z.infer<typeof reportDetailSchema>;
export type ReportDetailResponse = z.infer<typeof reportDetailResponseSchema>;
