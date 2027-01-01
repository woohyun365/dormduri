import {
  publicProfileTombstoneReasonSchema,
  publicProfileTombstoneSchema,
} from '@repo/profile-contract';
import { describe, expect, it } from 'vitest';
import { toTombstonePublicProfile } from './public-profile.presenter.js';

describe('toTombstonePublicProfile', () => {
  it.each(publicProfileTombstoneReasonSchema.options)(
    '볼 수 없는 프로필은 글 없이 이유 %s와 이름만 보낸다',
    (reason) => {
      const profile = toTombstonePublicProfile('user-1', {
        reason,
        displayName: '감자친구',
        relation: { type: 'GENERAL' },
        actions: {
          canBookmark: false,
          canRequestMatch: false,
          canStartChat: false,
          unavailableReasons: [],
        },
        resultRead: { resultReadable: false, context: 'NONE' },
      });

      expect(Object.keys(profile.tombstone)).toEqual(['reason', 'displayName']);
      expect(profile.tombstone.reason).toBe(reason);
      expect(publicProfileTombstoneSchema.safeParse(profile).success).toBe(true);
    },
  );
});
