import type { ProfileBasicsEditBlock, ProfileBasicsEditState } from '@repo/account-contract';

/**
 * Why the member cannot correct the campus or the gender now (docs/policies/profile-model.md PM-R171, PM-R172), in the
 * order a save checks: a member without a chance has to ask for one whatever the season says.
 */
export function buildProfileBasicsEditState(input: {
  campusCorrectionRemaining: number;
  genderCorrectionRemaining: number;
  lockedBySeason: boolean;
}): ProfileBasicsEditState {
  const blockOf = (remaining: number): ProfileBasicsEditBlock | null => {
    if (remaining !== 1) return 'OPERATOR_GRANT_REQUIRED';
    return input.lockedBySeason ? 'CURRENT_SEASON_REGISTRATION_LOCK' : null;
  };
  return {
    campusBlock: blockOf(input.campusCorrectionRemaining),
    genderBlock: blockOf(input.genderCorrectionRemaining),
  };
}
