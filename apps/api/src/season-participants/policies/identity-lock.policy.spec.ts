import { describe, expect, it } from 'vitest';
import { isIdentityLockedByRegistration } from './identity-lock.policy.js';

describe('identity lock policy', () => {
  it('registered participant와 open/matching/post-match season에서 identity를 잠근다', () => {
    expect(
      (['SEASON_OPEN', 'SEASON_MATCHING', 'SEASON_POST_MATCH'] as const).map((seasonState) =>
        isIdentityLockedByRegistration({ seasonState, participantRegistered: true }),
      ),
    ).toEqual([true, true, true]);
  });

  it('등록 전이거나, 시즌이 없거나, 잠그지 않는 시즌 상태면 잠그지 않는다', () => {
    expect(
      isIdentityLockedByRegistration({ seasonState: 'SEASON_OPEN', participantRegistered: false }),
    ).toBe(false);
    expect(isIdentityLockedByRegistration({ seasonState: null, participantRegistered: true })).toBe(
      false,
    );
    expect(
      isIdentityLockedByRegistration({
        seasonState: 'OFF_SEASON',
        participantRegistered: true,
      }),
    ).toBe(false);
  });
});
