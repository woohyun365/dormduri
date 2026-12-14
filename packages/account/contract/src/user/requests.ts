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
export type RequestAccountDeletion = z.infer<typeof requestAccountDeletionSchema>;
export type AccountDeletionRequestAccepted = z.infer<typeof accountDeletionRequestAcceptedSchema>;
