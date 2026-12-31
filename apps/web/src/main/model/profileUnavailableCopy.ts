import type { PublicProfileTombstoneReason } from '@repo/profile-contract';
import type { SeasonProfileHistoryEmptyReason } from '@repo/shared/season/participation';

/** Why another member's profile cannot be opened. The service sends the reason alone (fe.ds.copy-authority). */
export const publicProfileUnavailableMessages: Record<PublicProfileTombstoneReason, string> = {
  DETAIL_NOT_AVAILABLE_DIFFERENT_DORMITORY:
    '본인 기숙사 외의 사용자의 상세 프로필은 열람할 수 없습니다.',
  DETAIL_REQUIRES_REGISTRATION: '시즌 등록을 완료한 뒤 상세 프로필을 볼 수 있습니다.',
  DETAIL_REQUIRES_ASSIGNED_DORMITORY: '기숙사 배정이 완료된 뒤 상세 프로필을 볼 수 있습니다.',
  DETAIL_CONTEXT_NO_LONGER_VALID: '이 상세 프로필 진입 경로가 더 이상 유효하지 않습니다.',
  TARGET_NO_LONGER_DISCOVERABLE:
    '상대가 시즌 참여를 철회했거나 더 이상 공개 가능한 상태가 아닙니다.',
};

/** Why the member's own profile of a season in the match history cannot be shown. */
export const seasonProfileEmptyMessages: Record<SeasonProfileHistoryEmptyReason, string> = {
  NO_PREVIOUS_SEASON_PROFILE: '직전 시즌에 확인할 수 있는 내 시즌 프로필이 없어요.',
  SEASON_PROFILE_NOT_FOUND: '이 시즌에서 확인할 수 있는 내 프로필이 없어요.',
  PROFILE_NOT_AVAILABLE: '이 시즌 프로필 상세 정보를 더 이상 확인할 수 없어요.',
};

/** The same reasons where the home shows the last season alone, which it calls 직전 시즌. */
export const previousSeasonProfileEmptyMessages: Record<SeasonProfileHistoryEmptyReason, string> = {
  ...seasonProfileEmptyMessages,
  PROFILE_NOT_AVAILABLE: '직전 시즌 프로필 상세 정보를 더 이상 확인할 수 없어요.',
};
