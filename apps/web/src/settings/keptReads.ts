import type { ProfileBasicsEditState, RecoveryEmailStatusResponse } from '@repo/account-contract';
import type { CurrentUserResponse } from '@repo/shared/current-user';
import type { Keep } from '@/auth/pageMemory';

// What the tab keeps of the reads the settings and member pages share (auth/pageMemory.ts).
export const memberKeep: Keep<CurrentUserResponse> = { name: 'member' };
export const profileBasicsKeep: Keep<ProfileBasicsEditState> = { name: 'profile-basics' };
/** A wrong recovery address must not look like the one kept now (Owner 2026-12-26). */
export const recoveryEmailKeep: Keep<RecoveryEmailStatusResponse> = {
  name: 'recovery-email',
  dropOnFailure: true,
};
