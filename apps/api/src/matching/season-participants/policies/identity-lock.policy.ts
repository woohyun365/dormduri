import type { SeasonState } from '@repo/shared/season/runtime';

/** Season states in which a registered participant keeps the registered nickname and academic identity. */
export const IDENTITY_LOCK_SEASON_STATES: ReadonlySet<SeasonState> = new Set<SeasonState>([
  'SEASON_OPEN',
  'SEASON_MATCHING',
  'SEASON_POST_MATCH',
]);

/** The nickname lock of profile-model PM-R12 and PM-R126, and the academic identity lock of PM-R131. */
export function isIdentityLockedByRegistration(input: {
  seasonState: SeasonState | null;
  participantRegistered: boolean;
}) {
  return (
    input.participantRegistered &&
    input.seasonState !== null &&
    IDENTITY_LOCK_SEASON_STATES.has(input.seasonState)
  );
}
