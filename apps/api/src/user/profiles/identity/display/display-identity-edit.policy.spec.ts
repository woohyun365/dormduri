import { describe, expect, it } from 'vitest';
import { buildDisplayIdentityEditUnavailableReasons } from './display-identity-edit.policy.js';

describe('display identity edit policy', () => {
  it('registration lock과 cooldown reason을 current-user capability reason으로 조합한다', () => {
    expect(
      buildDisplayIdentityEditUnavailableReasons({
        nicknameLockedBySeason: true,
        nicknameCooldownActive: true,
      }),
    ).toEqual(['CURRENT_SEASON_REGISTRATION_LOCK', 'NICKNAME_COOLDOWN_ACTIVE']);
  });
});
