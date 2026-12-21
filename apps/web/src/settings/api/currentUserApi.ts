import {
  currentUserNicknameCheckResponseSchema,
  type CurrentUserNicknameCheckResponse,
  type UpdateCurrentUserRequest,
} from '@repo/account-contract';
import {
  currentUserResponseSchema,
  updateCurrentUserResponseSchema,
  type CurrentUserResponse,
  type UpdateCurrentUserResponse,
} from '@repo/shared/current-user';
import { signedInRequest, type AccountResult } from '@/auth/api';

// The settings and member pages' calls through the BFF: the member's own values, a change of them, and the check of a
// nickname before the change.
export const currentUserApi = {
  read: (signal?: AbortSignal): Promise<AccountResult<CurrentUserResponse>> =>
    signedInRequest('/api/users/me', currentUserResponseSchema, { signal }),

  update: (change: UpdateCurrentUserRequest): Promise<AccountResult<UpdateCurrentUserResponse>> =>
    signedInRequest('/api/users/me', updateCurrentUserResponseSchema, {
      method: 'PATCH',
      body: change,
    }),

  checkNickname: (nickname: string): Promise<AccountResult<CurrentUserNicknameCheckResponse>> =>
    signedInRequest('/api/users/me/nickname/check', currentUserNicknameCheckResponseSchema, {
      method: 'POST',
      body: { nickname },
    }),
};
