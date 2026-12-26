import type { LocalDateString } from '@repo/shared/date';

/** What became of the season participation of a restricted member whose account an operator withdraws. */
export interface RestrictedMemberDeregistration {
  /**
   * `WITHDRAWN`: taken out now. `NOT_REGISTERED`: nothing to take out. `RESTRICTION_ENDED`: the account can be used
   * again, so nothing was written. `ACTIVE_MATCH`, `SEASON_STAGE`: the season does not let the member go.
   */
  readonly outcome:
    'WITHDRAWN' | 'NOT_REGISTERED' | 'RESTRICTION_ENDED' | 'ACTIVE_MATCH' | 'SEASON_STAGE';
  /** The season the answer is about; null when the member's campus has none now. */
  readonly season: { readonly id: string; readonly endDate: LocalDateString } | null;
}

/** Takes a suspended or banned member out of the current season before the account goes. Implemented by the season side. */
export interface RestrictedMemberDeregistrationPort {
  deregisterRestrictedMember(userId: string, now: Date): Promise<RestrictedMemberDeregistration>;
}
