import { publicProfileTombstoneReasonSchema } from '@repo/profile-contract';
import { seasonProfileHistoryEmptyReasonSchema } from '@repo/shared/season/participation';
import { describe, expect, it } from 'vitest';
import {
  previousSeasonProfileEmptyMessages,
  publicProfileUnavailableMessages,
  seasonProfileEmptyMessages,
} from './profileUnavailableCopy';

describe('볼 수 없는 프로필의 이유', () => {
  it('상대 프로필의 이유마다 글이 하나씩 있다', () => {
    expect(publicProfileUnavailableMessages).toEqual({
      DETAIL_NOT_AVAILABLE_DIFFERENT_DORMITORY:
        '본인 기숙사 외의 사용자의 상세 프로필은 열람할 수 없습니다.',
      DETAIL_REQUIRES_REGISTRATION: '시즌 등록을 완료한 뒤 상세 프로필을 볼 수 있습니다.',
      DETAIL_REQUIRES_ASSIGNED_DORMITORY: '기숙사 배정이 완료된 뒤 상세 프로필을 볼 수 있습니다.',
      DETAIL_CONTEXT_NO_LONGER_VALID: '이 상세 프로필 진입 경로가 더 이상 유효하지 않습니다.',
      TARGET_NO_LONGER_DISCOVERABLE:
        '상대가 시즌 참여를 철회했거나 더 이상 공개 가능한 상태가 아닙니다.',
    });
    expect(Object.keys(publicProfileUnavailableMessages).sort()).toEqual(
      [...publicProfileTombstoneReasonSchema.options].sort(),
    );
  });

  it('내 지난 시즌 프로필의 이유마다 글이 있고, 볼 수 없게 된 글만 화면마다 다르다', () => {
    const shared = {
      NO_PREVIOUS_SEASON_PROFILE: '직전 시즌에 확인할 수 있는 내 시즌 프로필이 없어요.',
      SEASON_PROFILE_NOT_FOUND: '이 시즌에서 확인할 수 있는 내 프로필이 없어요.',
    };
    expect(seasonProfileEmptyMessages).toEqual({
      ...shared,
      PROFILE_NOT_AVAILABLE: '이 시즌 프로필 상세 정보를 더 이상 확인할 수 없어요.',
    });
    expect(previousSeasonProfileEmptyMessages).toEqual({
      ...shared,
      PROFILE_NOT_AVAILABLE: '직전 시즌 프로필 상세 정보를 더 이상 확인할 수 없어요.',
    });
    expect(Object.keys(seasonProfileEmptyMessages).sort()).toEqual(
      [...seasonProfileHistoryEmptyReasonSchema.options].sort(),
    );
  });
});
