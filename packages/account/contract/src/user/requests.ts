import { z } from 'zod';
import { userAcademicIdentitySchema } from './identity/academic.js';
import { displayIdentityNicknameSchema } from './identity/display.js';

export const updateCurrentUserDisplayIdentityRequestSchema = z.strictObject({
  nickname: displayIdentityNicknameSchema,
});

export const updateCurrentUserAcademicIdentityRequestSchema = userAcademicIdentitySchema;

export const updateCurrentUserRequestSchema = z.strictObject({
  displayIdentity: updateCurrentUserDisplayIdentityRequestSchema.optional(),
  academicIdentity: updateCurrentUserAcademicIdentityRequestSchema.optional(),
});

export const updateCurrentUserDisplayIdentityNoOpReasonSchema = z.enum(['SAME_NICKNAME']);
export const updateCurrentUserAcademicIdentityNoOpReasonSchema = z.enum(['SAME_ACADEMIC_IDENTITY']);

export const updateCurrentUserDisplayIdentityMutationResultSchema = z.strictObject({
  attempted: z.boolean(),
  changed: z.boolean(),
  noOpReason: updateCurrentUserDisplayIdentityNoOpReasonSchema.nullable(),
});

export const updateCurrentUserAcademicIdentityMutationResultSchema = z.strictObject({
  attempted: z.boolean(),
  changed: z.boolean(),
  noOpReason: updateCurrentUserAcademicIdentityNoOpReasonSchema.nullable(),
});

/**
 * `POST /api/users/me/nickname/check` (settings-hub D-ST3): the signed-in member's nickname check. Format, moderation
 * and uniqueness are judged by the same server policy owner as the signup check, so the request only trims and
 * canonicalizes. The check holds nothing; the save (`PATCH /api/users/me`) judges again.
 */
export const currentUserNicknameCheckRequestSchema = z.strictObject({
  nickname: displayIdentityNicknameSchema,
});

export const currentUserNicknameCheckRejectionReasonSchema = z.enum([
  'INVALID_FORMAT',
  'MODERATION_REJECTED',
  'ALREADY_TAKEN',
  'SAME_AS_CURRENT',
]);

export const currentUserNicknameCheckResponseSchema = z.discriminatedUnion('result', [
  z.strictObject({ result: z.literal('AVAILABLE') }),
  z.strictObject({
    result: z.literal('REJECTED'),
    reason: currentUserNicknameCheckRejectionReasonSchema,
  }),
]);

/** Why a member leaves. The service keeps how many chose each one and never who did. */
export const accountDeletionReasonSchema = z.enum([
  'NO_LONGER_NEEDED',
  'RARELY_USED',
  'NO_SUITABLE_MEMBER',
  'HARD_TO_USE',
  'FREQUENT_ERRORS',
  'UNCOMFORTABLE_WITH_MEMBER',
  'PRIVACY_CONCERN',
  'OTHER',
]);

export const ACCOUNT_DELETION_NOTE_MAX_LENGTH = 200;

export const requestAccountDeletionSchema = z
  .strictObject({
    password: z.string().min(1),
    /** Left out when the member chose none; the account is deleted all the same. */
    reason: accountDeletionReasonSchema.optional(),
    /** What the member wrote with the reason OTHER, which alone has a field for it. */
    note: z.string().trim().max(ACCOUNT_DELETION_NOTE_MAX_LENGTH).optional(),
  })
  .refine(({ reason, note }) => !note || reason === 'OTHER', { path: ['note'] });

/** Whether a note is taken now: only while the privacy policy in effect says so (docs/policies/account.md AC-R23). */
export const accountDeletionFormSchema = z.strictObject({ takesNote: z.boolean() });

// The retention end is left out: a hold longer than the normal 5 days would tell a reported user that
// an undecided report exists (incident-enforcement.md 피신고인 고지).
export const accountDeletionRequestAcceptedSchema = z.strictObject({
  state: z.literal('DEIDENTIFIED_RETAINED'),
  deletedAt: z.string(),
});

/** A suspended or banned member asks the operators to withdraw the account (incident-enforcement.md IE-R8). */
export const requestAccountWithdrawalSchema = z.strictObject({ password: z.string().min(1) });
/** The inquiry the request became, where the operators answer and the member takes it back. */
export const accountWithdrawalRequestedSchema = z.strictObject({ ticketId: z.string().min(1) });
export const accountWithdrawalCancelledSchema = z.strictObject({ cancelled: z.literal(true) });
/** An operator ran the withdrawal first, so the member cannot take the request back any more. */
export const ACCOUNT_WITHDRAWAL_ALREADY_RUN_CODE = 'ACCOUNT_WITHDRAWAL_ALREADY_RUN';

export type UpdateCurrentUserDisplayIdentityRequest = z.infer<
  typeof updateCurrentUserDisplayIdentityRequestSchema
>;
export type UpdateCurrentUserAcademicIdentityRequest = z.infer<
  typeof updateCurrentUserAcademicIdentityRequestSchema
>;
export type UpdateCurrentUserRequest = z.infer<typeof updateCurrentUserRequestSchema>;
export type UpdateCurrentUserDisplayIdentityNoOpReason = z.infer<
  typeof updateCurrentUserDisplayIdentityNoOpReasonSchema
>;
export type UpdateCurrentUserAcademicIdentityNoOpReason = z.infer<
  typeof updateCurrentUserAcademicIdentityNoOpReasonSchema
>;
export type UpdateCurrentUserDisplayIdentityMutationResult = z.infer<
  typeof updateCurrentUserDisplayIdentityMutationResultSchema
>;
export type UpdateCurrentUserAcademicIdentityMutationResult = z.infer<
  typeof updateCurrentUserAcademicIdentityMutationResultSchema
>;
export type CurrentUserNicknameCheckRequest = z.infer<typeof currentUserNicknameCheckRequestSchema>;
export type CurrentUserNicknameCheckRejectionReason = z.infer<
  typeof currentUserNicknameCheckRejectionReasonSchema
>;
export type CurrentUserNicknameCheckResponse = z.infer<
  typeof currentUserNicknameCheckResponseSchema
>;
export type AccountDeletionReason = z.infer<typeof accountDeletionReasonSchema>;
export type RequestAccountDeletion = z.infer<typeof requestAccountDeletionSchema>;
export type AccountDeletionForm = z.infer<typeof accountDeletionFormSchema>;
export type AccountDeletionRequestAccepted = z.infer<typeof accountDeletionRequestAcceptedSchema>;
export type RequestAccountWithdrawal = z.infer<typeof requestAccountWithdrawalSchema>;
export type AccountWithdrawalRequested = z.infer<typeof accountWithdrawalRequestedSchema>;
export type AccountWithdrawalCancelled = z.infer<typeof accountWithdrawalCancelledSchema>;
