import type { DisplayIdentityEditUnavailableReason } from '@repo/account-contract';

export function buildDisplayIdentityEditUnavailableReasons(input: {
  nicknameLockedBySeason: boolean;
  nicknameCooldownActive: boolean;
}): DisplayIdentityEditUnavailableReason[] {
  const reasons: DisplayIdentityEditUnavailableReason[] = [];
  if (input.nicknameLockedBySeason) {
    reasons.push('CURRENT_SEASON_REGISTRATION_LOCK');
  }
  if (input.nicknameCooldownActive) {
    reasons.push('NICKNAME_COOLDOWN_ACTIVE');
  }
  return reasons;
}
