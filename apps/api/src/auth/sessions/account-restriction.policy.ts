import type { UserAccountStatus } from '@repo/database/enums';

/** The account state columns the restriction reads. */
export interface AccountRestrictionState {
  readonly status: UserAccountStatus;
  readonly suspendedUntil: Date | null;
}

/**
 * A restriction in force: a suspension with its end time (`null` when it has none) or a ban. The API keeps the end
 * time as a `Date`; the login response carries it as the contract's ISO string.
 */
export type ResolvedAccountRestriction =
  | { readonly status: 'SUSPENDED'; readonly suspendedUntil: Date | null }
  | { readonly status: 'BANNED' };

/**
 * Whether the account is restricted at `now` (the database clock). Sign-in, session check and renewal all use this
 * one judgment (D-AST14, authentication AU-R40·AU-R46): a suspension holds until its end time and is released once
 * the clock reaches it, a suspension without an end holds until the state changes, and a ban holds whatever end time
 * the row carries. Every status is decided here, so a new status fails the typecheck until it is judged, and a value
 * outside the type fails closed.
 */
export function resolveAccountRestriction(
  account: AccountRestrictionState,
  now: Date,
): ResolvedAccountRestriction | null {
  switch (account.status) {
    case 'ACTIVE':
      return null;
    case 'BANNED':
      return { status: 'BANNED' };
    case 'SUSPENDED':
      if (account.suspendedUntil === null) {
        return { status: 'SUSPENDED', suspendedUntil: null };
      }
      return account.suspendedUntil.getTime() > now.getTime()
        ? { status: 'SUSPENDED', suspendedUntil: account.suspendedUntil }
        : null;
    default: {
      const unjudged: never = account.status;
      throw new Error(`Account status ${String(unjudged)} has no restriction judgment`);
    }
  }
}
