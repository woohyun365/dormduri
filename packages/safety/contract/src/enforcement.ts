import { z } from 'zod';
import { memberAppealTicketSchema } from './appeal.js';
import { isoDateTimeStringSchema } from './date.js';
import { recordSeasonScopeSchema, refuseSeasonIdWithSeasonScope } from './season.js';

// The first five values are the notice values of the season participation hide rows. The sanction ledger and the
// content measure add the rest: sanction kinds FEEDBACK, WARNING (the same value),
// CONTENT_RESTRICTION, SUSPENSION and PERMANENT_BAN map to the value of the same name, and a content measure maps to
// CONTENT_HIDDEN. The values the ledger does not write leave when the member contract is narrowed to the ledger values.
export const enforcementActionTypeSchema = z.enum([
  'WARNING',
  'MATCHING_RESTRICTION',
  'CHAT_RESTRICTION',
  'ACCOUNT_RESTRICTION',
  'CONTENT_VISIBILITY_RESTRICTION',
  'FEEDBACK',
  'CONTENT_RESTRICTION',
  'SUSPENSION',
  'PERMANENT_BAN',
  'CONTENT_HIDDEN',
]);
export const EnforcementActionType = enforcementActionTypeSchema.enum;

export const enforcementReasonCategorySchema = z.enum([
  'SEXUAL_HARASSMENT',
  'THREAT',
  'PERSONAL_INFO_EXPOSURE',
  'GENDER_IMPERSONATION',
  'FALSE_PROFILE',
  'SPAM_OR_AD',
  'HATE_OR_DISCRIMINATION',
  'POLICY_VIOLATION',
  'SAFETY_REVIEW',
  'ADMIN_ACTION',
  'OTHER',
]);
export const EnforcementReasonCategory = enforcementReasonCategorySchema.enum;

export const enforcementNoticeStatusSchema = z.enum(['ACTIVE', 'ENDED']);
export const EnforcementNoticeStatus = enforcementNoticeStatusSchema.enum;

const enforcementCursorSchema = z.string().trim().min(1).max(512);

export const listEnforcementNoticesQuerySchema = z
  .strictObject({
    cursor: enforcementCursorSchema.optional().nullable(),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
    status: enforcementNoticeStatusSchema.optional(),
    seasonId: z.string().trim().min(1).max(128).optional(),
    seasonScope: recordSeasonScopeSchema.optional(),
  })
  .superRefine(refuseSeasonIdWithSeasonScope);

export const enforcementNoticeSchema = z.strictObject({
  id: z.string().trim().min(1).max(160),
  actionType: enforcementActionTypeSchema,
  reasonCategory: enforcementReasonCategorySchema,
  status: enforcementNoticeStatusSchema,
  seasonLabel: z.string().trim().min(1).max(80).nullable(),
  scopeLabel: z.string().trim().min(1).max(120),
  policyBasisSummary: z.string().trim().min(1).max(240),
  effectiveFrom: isoDateTimeStringSchema,
  effectiveUntil: isoDateTimeStringSchema.nullable(),
  createdAt: isoDateTimeStringSchema,
});

export const enforcementNoticeListResponseSchema = z.strictObject({
  items: z.array(enforcementNoticeSchema),
  pageInfo: z.strictObject({
    hasNextPage: z.boolean(),
    nextCursor: enforcementCursorSchema.nullable(),
  }),
});

// One enforcement notice of the member (GET /api/enforcements/:enforcementNoticeId, incident-enforcement.md notice to
// the reported member) with the member's latest appeal ticket that points at it (a re-inquiry after RESOLVED opens a new
// ticket, support-communication.md). The id is sanction:<id> or content-measure:<id> once the ledger exists.
export const enforcementNoticeDetailSchema = z.strictObject({
  ...enforcementNoticeSchema.shape,
  appeal: memberAppealTicketSchema.nullable(),
});

export const enforcementNoticeDetailResponseSchema = z.strictObject({
  notice: enforcementNoticeDetailSchema,
});

export type EnforcementActionType = z.infer<typeof enforcementActionTypeSchema>;
export type EnforcementReasonCategory = z.infer<typeof enforcementReasonCategorySchema>;
export type EnforcementNoticeStatus = z.infer<typeof enforcementNoticeStatusSchema>;
export type ListEnforcementNoticesQuery = z.infer<typeof listEnforcementNoticesQuerySchema>;
export type EnforcementNotice = z.infer<typeof enforcementNoticeSchema>;
export type EnforcementNoticeListResponse = z.infer<typeof enforcementNoticeListResponseSchema>;
export type EnforcementNoticeDetail = z.infer<typeof enforcementNoticeDetailSchema>;
export type EnforcementNoticeDetailResponse = z.infer<typeof enforcementNoticeDetailResponseSchema>;
