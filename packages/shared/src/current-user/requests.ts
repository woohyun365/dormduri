import { z } from 'zod';
import {
  updateCurrentUserAcademicIdentityMutationResultSchema,
  updateCurrentUserDisplayIdentityMutationResultSchema,
} from '@repo/account-contract';
import { currentUserResponseSchema, dismissedNoticeKeySchema } from './current-user.js';

export const updateCurrentUserResponseSchema = z.strictObject({
  currentUser: currentUserResponseSchema,
  mutation: z.strictObject({
    displayIdentity: updateCurrentUserDisplayIdentityMutationResultSchema,
    academicIdentity: updateCurrentUserAcademicIdentityMutationResultSchema,
  }),
});

export const dismissCurrentUserOnboardingNoticeRequestSchema = z.strictObject({
  noticeKey: dismissedNoticeKeySchema,
});

export type UpdateCurrentUserResponse = z.infer<typeof updateCurrentUserResponseSchema>;
export type DismissCurrentUserOnboardingNoticeRequest = z.infer<
  typeof dismissCurrentUserOnboardingNoticeRequestSchema
>;
