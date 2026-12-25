import { z } from 'zod';
import { cursorComplete, cursorMessage, pageCursorSchema, pageQueryShape } from './paging.js';
import { backofficeReportReasonSchema } from './reports.js';

/**
 * Backoffice word list, nickname review and nickname enforcement. A write names a fixed reason code, never free text
 * (docs/policies/operator-access.md OA-R7), and one that meets a row changed since the operator read it is refused with
 * the backoffice error code `conflict`. Unknown fields are refused at every level, as in the member contract.
 */

const idSchema = z.uuid();
const isoDateTimeSchema = z.iso.datetime({ offset: true });
const countSchema = z.number().int().min(0);

/** Blocked text is refused where the surface says; a reserved nickname is refused to members only. */
export const moderationTermCategorySchema = z.enum(['BLOCKED_TEXT', 'RESERVED_NICKNAME']);
export const moderationTermMatchModeSchema = z.enum(['EXACT', 'INCLUDES', 'PREFIX']);
export const moderationTermSurfaceSchema = z.enum(['ALL', 'NICKNAME', 'INTRO']);
/** The reference seed owns `REFERENCE` rows; operators read them and write `OPERATIONS` rows only. */
export const moderationTermSourceSchema = z.enum(['REFERENCE', 'OPERATIONS']);
/** Why the list changes: a report or review found the word, the policy changed, or the row stops proper text. */
export const moderationTermWriteReasonSchema = z.enum([
  'REVIEW_FINDING',
  'POLICY_UPDATE',
  'FALSE_POSITIVE',
]);

// Matching drops spaces, punctuation and symbols first, so a term of those alone would be empty and match every text.
const termTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/[\p{L}\p{N}]/u, { message: 'a term has a letter or a number' });

const reservedOnNicknames = (term: {
  category: z.infer<typeof moderationTermCategorySchema>;
  surface: z.infer<typeof moderationTermSurfaceSchema>;
}) => term.category !== 'RESERVED_NICKNAME' || term.surface === 'NICKNAME';
const reservedOnNicknamesIssue = {
  path: ['surface'],
  message: 'a reserved nickname applies to nicknames only',
};

export const moderationTermSchema = z
  .strictObject({
    id: idSchema,
    term: z.string().min(1),
    category: moderationTermCategorySchema,
    matchMode: moderationTermMatchModeSchema,
    surface: moderationTermSurfaceSchema,
    source: moderationTermSourceSchema,
    isActive: z.boolean(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .refine(reservedOnNicknames, reservedOnNicknamesIssue);

export const moderationTermListQuerySchema = z
  .strictObject({
    /** Finds terms that contain this text, compared as the matching does. */
    text: termTextSchema.optional(),
    category: moderationTermCategorySchema.optional(),
    surface: moderationTermSurfaceSchema.optional(),
    source: moderationTermSourceSchema.optional(),
    active: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
    ...pageQueryShape,
  })
  .refine(cursorComplete, cursorMessage);
export const moderationTermListResponseSchema = z.strictObject({
  terms: z.array(moderationTermSchema).max(100),
  nextPage: pageCursorSchema.nullable(),
});

export const moderationTermCreateRequestSchema = z
  .strictObject({
    term: termTextSchema,
    category: moderationTermCategorySchema,
    matchMode: moderationTermMatchModeSchema,
    surface: moderationTermSurfaceSchema,
    reason: moderationTermWriteReasonSchema,
  })
  .refine(reservedOnNicknames, reservedOnNicknamesIssue);
/** Changes how an operations term applies. Another word or category is another term. */
export const moderationTermUpdateRequestSchema = z
  .strictObject({
    /** The category of the term the operator read; the API refuses another one, as it does a changed `updatedAt`. */
    category: moderationTermCategorySchema,
    matchMode: moderationTermMatchModeSchema,
    surface: moderationTermSurfaceSchema,
    isActive: z.boolean(),
    /** `updatedAt` of the term the operator read. */
    expectedUpdatedAt: isoDateTimeSchema,
    reason: moderationTermWriteReasonSchema,
  })
  .refine(reservedOnNicknames, reservedOnNicknamesIssue);

/** One check of every nickname against the word list. It changes no nickname; it opens and clears review items. */
export const nicknameRecheckSchema = z.strictObject({
  checkedAt: isoDateTimeSchema,
  checkedCount: countSchema,
  openedCount: countSchema,
  clearedCount: countSchema,
});
export const moderationTermWriteResponseSchema = z.strictObject({
  term: moderationTermSchema,
  /** null when the term was saved but the check after it failed; the screen offers to run it again. */
  recheck: nicknameRecheckSchema.nullable(),
});
export const nicknameRecheckResponseSchema = z.strictObject({ recheck: nicknameRecheckSchema });

/** `CLEARED`: a later check no longer finds the nickname. `DISMISSED`: an operator found nothing wrong. */
export const nicknameReviewStatusSchema = z.enum(['OPEN', 'DISMISSED', 'ENFORCED', 'CLEARED']);

/** A row never shows the nickname: the operator opens the member for the purpose `NICKNAME_REVIEW` to see it (OA-R12). */
export const nicknameReviewItemSchema = z
  .strictObject({
    id: idSchema,
    userId: idSchema,
    status: nicknameReviewStatusSchema,
    detectedAt: isoDateTimeSchema,
    closedAt: isoDateTimeSchema.nullable(),
  })
  .refine((item) => (item.status === 'OPEN') === (item.closedAt === null), {
    path: ['closedAt'],
    message: 'an item has a closing time exactly when it is no longer open',
  });
export const nicknameReviewListQuerySchema = z
  .strictObject({ status: nicknameReviewStatusSchema.default('OPEN'), ...pageQueryShape })
  .refine(cursorComplete, cursorMessage);
export const nicknameReviewListResponseSchema = z.strictObject({
  items: z.array(nicknameReviewItemSchema).max(100),
  nextPage: pageCursorSchema.nullable(),
  openCount: countSchema,
  /** null before the first check. */
  lastRecheck: nicknameRecheckSchema.nullable(),
});
/** Closes an item as nothing wrong. A nickname the member changed since the operator read it is not closed unseen. */
export const nicknameReviewDismissRequestSchema = z.strictObject({
  expectedNickname: z.string().min(1).max(40),
});
export const nicknameReviewDismissResponseSchema = z.strictObject({
  item: nicknameReviewItemSchema,
});

/** Why an operator replaces a nickname; values of the database enum `DisplayIdentityNicknameChangeReason`. */
export const nicknameEnforceReasonSchema = z.enum([
  'RESERVED_OR_BLOCKED_TERM',
  'REPORT_REVIEW',
  'SAFETY_INCIDENT',
]);
/** Replaces the nickname with a generated temporary one. The operator does not choose the new value. */
export const nicknameEnforceRequestSchema = z.strictObject({
  /** The nickname the operator judged; one the member changed since is not replaced. */
  expectedNickname: z.string().min(1).max(40),
  reason: nicknameEnforceReasonSchema,
  /** The policy the nickname breaks; the member reads it as the reason of the measure. */
  category: backofficeReportReasonSchema,
});
export const nicknameEnforceResponseSchema = z.strictObject({
  temporaryNickname: z.string().min(1).max(40),
  /** The measure a restore or an appeal names. */
  contentMeasureId: idSchema,
  enforcedAt: isoDateTimeSchema,
});
/**
 * What restoring a nickname measure did to the live nickname. It stays when the member already chose another one, or when
 * another member took the original meanwhile.
 */
export const nicknameRestoreOutcomeSchema = z.enum([
  'RESTORED',
  'KEPT_MEMBER_CHOICE',
  'KEPT_ORIGINAL_TAKEN',
]);

export type ModerationTerm = z.infer<typeof moderationTermSchema>;
export type ModerationTermWriteReason = z.infer<typeof moderationTermWriteReasonSchema>;
export type ModerationTermListQuery = z.infer<typeof moderationTermListQuerySchema>;
export type ModerationTermListResponse = z.infer<typeof moderationTermListResponseSchema>;
export type ModerationTermCreateRequest = z.infer<typeof moderationTermCreateRequestSchema>;
export type ModerationTermUpdateRequest = z.infer<typeof moderationTermUpdateRequestSchema>;
export type ModerationTermWriteResponse = z.infer<typeof moderationTermWriteResponseSchema>;
export type NicknameRecheck = z.infer<typeof nicknameRecheckSchema>;
export type NicknameRecheckResponse = z.infer<typeof nicknameRecheckResponseSchema>;
export type NicknameReviewStatus = z.infer<typeof nicknameReviewStatusSchema>;
export type NicknameReviewItem = z.infer<typeof nicknameReviewItemSchema>;
export type NicknameReviewListQuery = z.infer<typeof nicknameReviewListQuerySchema>;
export type NicknameReviewListResponse = z.infer<typeof nicknameReviewListResponseSchema>;
export type NicknameReviewDismissRequest = z.infer<typeof nicknameReviewDismissRequestSchema>;
export type NicknameReviewDismissResponse = z.infer<typeof nicknameReviewDismissResponseSchema>;
export type NicknameEnforceReason = z.infer<typeof nicknameEnforceReasonSchema>;
export type NicknameEnforceRequest = z.infer<typeof nicknameEnforceRequestSchema>;
export type NicknameEnforceResponse = z.infer<typeof nicknameEnforceResponseSchema>;
export type NicknameRestoreOutcome = z.infer<typeof nicknameRestoreOutcomeSchema>;
