import { DISPLAY_IDENTITY_NICKNAME_CHANGE_INTERVAL_DAYS } from '@repo/account-contract';

const CHANGE_INTERVAL_MS = DISPLAY_IDENTITY_NICKNAME_CHANGE_INTERVAL_DAYS * 24 * 60 * 60 * 1000;

export function hasNicknameCooldown(nicknameChangedAt: Date | null, now: Date): boolean {
  if (!nicknameChangedAt) {
    return false;
  }

  return now.getTime() < nicknameChangedAt.getTime() + CHANGE_INTERVAL_MS;
}
