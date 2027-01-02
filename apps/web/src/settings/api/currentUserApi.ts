import {
  currentUserNicknameCheckResponseSchema,
  profileBasicsEditStateSchema,
  type CorrectProfileBasicsRequest,
  type CurrentUserNicknameCheckResponse,
  type ProfileBasicsEditState,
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

  /** Whether the member can correct the campus and the gender now, which the member's own values do not say. */
  readBasics: (signal?: AbortSignal): Promise<AccountResult<ProfileBasicsEditState>> =>
    signedInRequest('/api/users/me/profile-basics', profileBasicsEditStateSchema, { signal }),

  correctBasics: (
    correction: CorrectProfileBasicsRequest,
  ): Promise<AccountResult<CurrentUserResponse>> =>
    signedInRequest('/api/users/me/profile-basics', currentUserResponseSchema, {
      method: 'PATCH',
      body: correction,
    }),

  checkNickname: (nickname: string): Promise<AccountResult<CurrentUserNicknameCheckResponse>> =>
    signedInRequest('/api/users/me/nickname/check', currentUserNicknameCheckResponseSchema, {
      method: 'POST',
      body: { nickname },
    }),
};
