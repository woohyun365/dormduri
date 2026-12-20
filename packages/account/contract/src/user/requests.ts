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

export const requestAccountDeletionSchema = z.strictObject({
  password: z.string().min(1),
});

// The retention end is left out: a hold longer than the normal 5 days would tell a reported user that
// an undecided report exists (incident-enforcement.md 피신고인 고지).
export const accountDeletionRequestAcceptedSchema = z.strictObject({
  state: z.literal('DEIDENTIFIED_RETAINED'),
  deletedAt: z.string(),
});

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
export type RequestAccountDeletion = z.infer<typeof requestAccountDeletionSchema>;
export type AccountDeletionRequestAccepted = z.infer<typeof accountDeletionRequestAcceptedSchema>;
