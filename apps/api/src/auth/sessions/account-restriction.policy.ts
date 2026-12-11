import type { UserAccountStatus } from '@repo/database/enums';

/** The account state columns the restriction reads. */
export interface AccountRestrictionState {
  readonly status: UserAccountStatus;
  readonly suspendedUntil: Date | null;
}

/** A restriction in force: a suspension with its end time (`null` when it has none) or a ban. */
export type AccountRestriction =
  | { readonly status: 'SUSPENDED'; readonly suspendedUntil: Date | null }
  | { readonly status: 'BANNED' };

/**
 * Whether the account is restricted at `now` (the database clock). Sign-in, session check and renewal all use this
 * one judgment (D-AST14, authentication AU-R40·AU-R46): a suspension holds until its end time and is released once
 * the clock reaches it, a suspension without an end holds until the state changes, and a ban holds whatever end time
 * the row carries.
 */
export function resolveAccountRestriction(
  account: AccountRestrictionState,
  now: Date,
): AccountRestriction | null {
  if (account.status === 'BANNED') {
    return { status: 'BANNED' };
  }
  if (account.status !== 'SUSPENDED') {
    return null;
  }
  if (account.suspendedUntil === null) {
    return { status: 'SUSPENDED', suspendedUntil: null };
  }
  return account.suspendedUntil.getTime() > now.getTime()
    ? { status: 'SUSPENDED', suspendedUntil: account.suspendedUntil }
    : null;
}
