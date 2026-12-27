import { z } from 'zod';
import { pageQueryShape } from './paging.js';
import { operationsReportRiskTierSchema } from './responses.js';

/**
 * Backoffice report review: the queue, the recorded detail, the start of a review and the decision. The member service
 * gives the ids, which are not all UUIDs. Unknown fields are refused at every level, so a member's data the API adds by
 * mistake fails the BFF parse instead of being dropped unseen.
 */

const memberServiceIdSchema = z.string().min(1).max(128);
const isoDateTimeSchema = z.iso.datetime({ offset: true });
const nullableDateTimeSchema = isoDateTimeSchema.nullable();

export const backofficeReportTargetTypeSchema = z.enum([
  'PROFILE',
  'MATCH_REQUEST',
  'CHAT_THREAD',
  'CHAT_MESSAGE',
  'SUPPORT_TICKET',
]);
export const backofficeReportReasonSchema = z.enum([
  'SEXUAL_HARASSMENT',
  'THREAT',
  'PERSONAL_INFO_EXPOSURE',
  'GENDER_IMPERSONATION',
  'FALSE_PROFILE',
  'SPAM_OR_AD',
  'HATE_OR_DISCRIMINATION',
  'OTHER',
]);
/** What a content measure reached: a text it hid, or the nickname it replaced. */
export const contentMeasureTargetTypeSchema = z.enum([
  'SEASON_PROFILE_INTRO',
  'MATCH_REQUEST_NOTE',
  'NICKNAME',
]);
export const backofficeReportStatusSchema = z.enum(['SUBMITTED', 'IN_REVIEW', 'RESOLVED']);
export const backofficeReportResolutionSchema = z.enum(['DISMISSED', 'NO_ACTION', 'ACTION_TAKEN']);

export const sanctionSeveritySchema = z.enum(['MINOR', 'MAJOR', 'CRITICAL']);
/** The steps of the sanction ladder. Feedback is the first notice of a mismatch and no step of it. */
export const sanctionStepKindSchema = z.enum([
  'WARNING',
  'CONTENT_RESTRICTION',
  'SUSPENSION',
  'PERMANENT_BAN',
]);
export const sanctionKindSchema = z.enum(['FEEDBACK', ...sanctionStepKindSchema.options]);
/** Hidden from other members, or taken out of the season. */
export const participationHoldSchema = z.enum(['HIDE', 'DEACTIVATE']);

/** Without `status` the queue holds the open reports. The highest risk comes first, then the longest wait. */
export const backofficeReportQueueQuerySchema = z.strictObject({
  status: backofficeReportStatusSchema.optional(),
  riskTier: operationsReportRiskTierSchema.optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: pageQueryShape.limit,
});

const reportStageShape = {
  status: backofficeReportStatusSchema,
  reviewStartedAt: nullableDateTimeSchema,
  closedAt: nullableDateTimeSchema,
  resolution: backofficeReportResolutionSchema.nullable(),
};
const reportRowShape = {
  id: memberServiceIdSchema,
  targetType: backofficeReportTargetTypeSchema,
  reason: backofficeReportReasonSchema,
  riskTier: operationsReportRiskTierSchema,
  receivedAt: isoDateTimeSchema,
  ...reportStageShape,
};

/** A row names neither member and holds nothing they wrote (operator-access.md OA-R12). */
export const backofficeReportQueueResponseSchema = z.strictObject({
  items: z.array(z.strictObject(reportRowShape)).max(100),
  pageInfo: z.strictObject({
    hasNextPage: z.boolean(),
    nextCursor: z.string().min(1).nullable(),
  }),
});

/**
 * A text the report is about, or a message shown for its context. `RETAINED`: the original is in the restricted store
 * and is read through a retention request only (operator-access.md OA-R11). `DELETED`: the text was deleted, or
 * the kept original was disposed. `EMPTY`: the member wrote nothing there.
 */
export const reportedTextSchema = z
  .strictObject({
    kind: z.enum(['SEASON_PROFILE_INTRO', 'MATCH_REQUEST_NOTE', 'CHAT_MESSAGE']),
    author: z.enum(['REPORTED_MEMBER', 'REPORTER']),
    state: z.enum(['SHOWN', 'HIDDEN', 'RETAINED', 'DELETED', 'EMPTY']),
    text: z.string().min(1).nullable(),
    sentAt: nullableDateTimeSchema,
    /** The text the report names, not one shown for its context. */
    reported: z.boolean(),
  })
  .refine(({ state, text }) => (state === 'SHOWN' || state === 'HIDDEN') === (text !== null), {
    path: ['text'],
    message: 'only a text that is still here is shown',
  });

/** The reported member: what they got in the last three years and the next step of the ladder for each severity. */
const reportedMemberSchema = z.strictObject({
  userId: memberServiceIdSchema,
  /** Such a member gets no notification and no account restriction; the record is still kept. */
  withdrawn: z.boolean(),
  sanctions: z.array(
    z.strictObject({
      id: memberServiceIdSchema,
      kind: sanctionKindSchema,
      severity: sanctionSeveritySchema,
      reason: backofficeReportReasonSchema,
      startsAt: isoDateTimeSchema,
      endsAt: nullableDateTimeSchema,
      revokedAt: nullableDateTimeSchema,
      /** The operator put another measure in its place, rather than only taking it back. */
      replaced: z.boolean(),
    }),
  ),
  contentMeasures: z.array(
    z.strictObject({
      id: memberServiceIdSchema,
      targetType: contentMeasureTargetTypeSchema,
      status: z.enum(['HIDDEN', 'DELETED', 'RESTORED']),
      reason: backofficeReportReasonSchema,
      hiddenAt: isoDateTimeSchema,
      closedAt: nullableDateTimeSchema,
    }),
  ),
  suggestedSteps: z.strictObject({
    MINOR: sanctionStepKindSchema,
    MAJOR: sanctionStepKindSchema,
    CRITICAL: sanctionStepKindSchema,
  }),
  /** How many measures of accounts the member withdrew before the suggested steps count; left out when there are none. */
  earlierMeasureCount: z.number().int().min(1).optional(),
});

/** One report as the operator decides it; the API records the read. Both members are ids, without name or email. */
export const backofficeReportDetailResponseSchema = z.strictObject({
  report: z.strictObject({
    ...reportRowShape,
    reporterUserId: memberServiceIdSchema,
    /** What the reporter wrote. */
    detail: z.string().min(1).nullable(),
    /** The nickname the reported profile had when the report came in; null for the other targets. */
    targetDisplayName: z.string().min(1).nullable(),
    season: z.strictObject({ id: memberServiceIdSchema, name: z.string().min(1) }).nullable(),
  }),
  reportedTexts: z.array(reportedTextSchema),
  reportedMember: reportedMemberSchema.nullable(),
  /** What a decision can reach now; the API refuses the rest as a `conflict`. */
  available: z.strictObject({
    /** A shown text that the reported member wrote. */
    hideReportedText: z.boolean(),
    /** The reported participation is in a season that has not ended. */
    contentRestriction: z.boolean(),
  }),
});

/**
 * Why the operator took another step than the suggested one; the API refuses one without it as a `conflict` and drops it
 * from the suggested step. It stays on the sanction and out of the audit row (operator-access.md OA-R7).
 */
const stepOverrideReasonSchema = z.string().trim().min(1).max(500).nullable();

export const reportSanctionRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('FEEDBACK') }),
  z.strictObject({
    kind: sanctionStepKindSchema.exclude(['CONTENT_RESTRICTION']),
    severity: sanctionSeveritySchema,
    stepOverrideReason: stepOverrideReasonSchema,
  }),
  z.strictObject({
    kind: z.literal('CONTENT_RESTRICTION'),
    severity: sanctionSeveritySchema,
    participationHold: participationHoldSchema,
    stepOverrideReason: stepOverrideReasonSchema,
  }),
]);

/**
 * The one decision that closes a report. `ACTION_TAKEN` names at least one measure and the others name none, so what the
 * reporter hears matches what was done.
 */
export const backofficeReportDecisionRequestSchema = z.discriminatedUnion('resolution', [
  z.strictObject({ resolution: z.enum(['DISMISSED', 'NO_ACTION']) }),
  z
    .strictObject({
      resolution: z.literal('ACTION_TAKEN'),
      /** The category the operator found, which the member is told; the reporter may have picked another. */
      reason: backofficeReportReasonSchema,
      sanction: reportSanctionRequestSchema.nullable(),
      /** Hides the reported intro or note and keeps it for the appeal. */
      hideReportedText: z.boolean(),
    })
    .refine(({ sanction, hideReportedText }) => sanction !== null || hideReportedText, {
      path: ['sanction'],
      message: 'an action names a sanction or a hidden text',
    })
    .refine(({ sanction, reason }) => sanction?.kind !== 'FEEDBACK' || reason === 'FALSE_PROFILE', {
      path: ['reason'],
      message: 'feedback answers a profile mismatch only',
    }),
]);

/**
 * The state after a review start or a decision. The screen shows it without reading the report again, because each read
 * is recorded as one more view.
 */
export const backofficeReportCommandResponseSchema = z.strictObject({
  reportId: memberServiceIdSchema,
  ...reportStageShape,
});

export type BackofficeReportQueueQuery = z.infer<typeof backofficeReportQueueQuerySchema>;
export type BackofficeReportQueueResponse = z.infer<typeof backofficeReportQueueResponseSchema>;
export type BackofficeReportDetailResponse = z.infer<typeof backofficeReportDetailResponseSchema>;
export type ReportSanctionRequest = z.infer<typeof reportSanctionRequestSchema>;
export type BackofficeReportDecisionRequest = z.infer<typeof backofficeReportDecisionRequestSchema>;
export type BackofficeReportCommandResponse = z.infer<typeof backofficeReportCommandResponseSchema>;
