import { z } from 'zod';
import { memberAppealDecisionSchema, memberAppealTicketSchema } from './appeal.js';
import { isoDateTimeStringSchema } from './date.js';
import { recordSeasonScopeSchema, refuseSeasonIdWithSeasonScope } from './season.js';
import { recordYearFilterSchema } from './year.js';

// The five sanction kinds map to the value of the same name. A content measure maps to NICKNAME_REPLACED when it replaced
// the nickname and to CONTENT_HIDDEN when it hid a text.
export const enforcementActionTypeSchema = z.enum([
  'FEEDBACK',
  'WARNING',
  'CONTENT_RESTRICTION',
  'SUSPENSION',
  'PERMANENT_BAN',
  'CONTENT_HIDDEN',
  'NICKNAME_REPLACED',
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

/**
 * How an operator took a measure back: revoked, replaced by another one, or a hidden text shown again. A measure in
 * force or one that ran its course has none.
 */
export const enforcementClosureSchema = z.enum(['REVOKED', 'REPLACED', 'RESTORED']);

/**
 * Years after the withdrawal at most during which the email of a member who withdrew while banned, suspended or reported
 * cannot open a new account (docs/policies/incident-enforcement.md IE-R5).
 */
export const REGISTRATION_BLOCK_MAX_YEARS = 3;

/** What a measure limits. The member's Web writes the words, with the season's name before those of a season. */
export const enforcementScopeSchema = z.enum([
  'NOTICE_ONLY',
  'RECORD_ONLY',
  'SEASON_MATCHING',
  'SERVICE',
  'SEASON_PROFILE_INTRO',
  'MATCH_REQUEST_NOTE',
  'NICKNAME',
]);
export const EnforcementScope = enforcementScopeSchema.enum;

/** The ground of a measure in the policy, told to the member. The member's Web writes the words. */
export const enforcementPolicyBasisSchema = z.enum([
  'PROFILE_MISMATCH_REPORTED',
  'SERVICE_RULE_VIOLATION',
  'VIOLATING_CONTENT',
  'SERIOUS_OR_REPEATED_VIOLATION',
  'REPORTED_CONTENT_UNDER_REVIEW',
  'NICKNAME_RULE_VIOLATION',
]);
export const EnforcementPolicyBasis = enforcementPolicyBasisSchema.enum;

const enforcementCursorSchema = z.string().trim().min(1).max(512);

export const listEnforcementNoticesQuerySchema = z
  .strictObject({
    cursor: enforcementCursorSchema.optional().nullable(),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20),
    status: enforcementNoticeStatusSchema.optional(),
    seasonId: z.string().trim().min(1).max(128).optional(),
    seasonScope: recordSeasonScopeSchema.optional(),
    year: recordYearFilterSchema.optional(),
  })
  .superRefine(refuseSeasonIdWithSeasonScope);

export const enforcementNoticeSchema = z.strictObject({
  id: z.string().trim().min(1).max(160),
  actionType: enforcementActionTypeSchema,
  reasonCategory: enforcementReasonCategorySchema,
  status: enforcementNoticeStatusSchema,
  closure: enforcementClosureSchema.optional(),
  seasonLabel: z.string().trim().min(1).max(80).nullable(),
  scope: enforcementScopeSchema,
  policyBasis: enforcementPolicyBasisSchema,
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
// ticket, support-communication.md). The id is sanction.<id> or content-measure.<id>.
export const enforcementNoticeDetailSchema = z.strictObject({
  ...enforcementNoticeSchema.shape,
  appeal: z
    .strictObject({
      ...memberAppealTicketSchema.shape,
      // Sent only once the appeal is decided.
      appealDecision: memberAppealDecisionSchema.optional(),
    })
    .nullable(),
  // The measure came from the decision on an appeal. That decision is final, so this measure takes no appeal
  // (incident-enforcement.md IE-R9). Sent only when it is so.
  fromAppealDecision: z.literal(true).optional(),
});

export const enforcementNoticeDetailResponseSchema = z.strictObject({
  notice: enforcementNoticeDetailSchema,
});

export type EnforcementActionType = z.infer<typeof enforcementActionTypeSchema>;
export type EnforcementReasonCategory = z.infer<typeof enforcementReasonCategorySchema>;
export type EnforcementNoticeStatus = z.infer<typeof enforcementNoticeStatusSchema>;
export type EnforcementClosure = z.infer<typeof enforcementClosureSchema>;
export type EnforcementScope = z.infer<typeof enforcementScopeSchema>;
export type EnforcementPolicyBasis = z.infer<typeof enforcementPolicyBasisSchema>;
export type ListEnforcementNoticesQuery = z.infer<typeof listEnforcementNoticesQuerySchema>;
export type EnforcementNotice = z.infer<typeof enforcementNoticeSchema>;
export type EnforcementNoticeListResponse = z.infer<typeof enforcementNoticeListResponseSchema>;
export type EnforcementNoticeDetail = z.infer<typeof enforcementNoticeDetailSchema>;
export type EnforcementNoticeDetailResponse = z.infer<typeof enforcementNoticeDetailResponseSchema>;
