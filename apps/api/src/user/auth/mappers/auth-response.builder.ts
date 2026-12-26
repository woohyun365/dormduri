import type {
  AccountRestriction,
  AuthenticatedSessionUser,
  LoginResponse,
  ApiSessionResponse,
} from '@repo/account-contract';
import type { ResolvedAccountRestriction } from '../sessions/account-restriction.policy.js';

export function toLoginSuccessResult(
  accessToken: string,
  user: AuthenticatedSessionUser,
  // Login reports the reconsent gate; signup leaves it out (a new member has just consented, and the signup
  // success contract is strict).
  options: {
    renewalToken: string;
    rememberMe: boolean;
    reconsentRequired?: boolean;
    restriction?: ResolvedAccountRestriction | null;
  },
): LoginResponse {
  return {
    success: true,
    accessToken,
    renewalToken: options.renewalToken,
    rememberMe: options.rememberMe,
    user,
    ...gateFields(options.reconsentRequired === true, options.restriction ?? null),
  };
}

export function toAuthenticatedSessionResult(
  user: AuthenticatedSessionUser,
  reconsentRequired: boolean,
  restriction: ResolvedAccountRestriction | null = null,
): ApiSessionResponse {
  return {
    authenticated: true,
    user,
    ...gateFields(reconsentRequired, restriction),
  };
}

/** The restriction as the contract carries it: the end time as an ISO string, and none for a ban. */
export function toAccountRestriction(restriction: ResolvedAccountRestriction): AccountRestriction {
  return restriction.status === 'BANNED'
    ? { status: 'BANNED' }
    : {
        status: 'SUSPENDED',
        suspendedUntil: restriction.suspendedUntil?.toISOString() ?? null,
      };
}

/**
 * The reconsent field goes out only while the member owes reconsent (AU-R156), the restriction only while the account
 * is suspended or banned (AU-R164). A Web build from before a field parses these responses with strict schemas, so a
 * member with neither gets the response it already knows. A restricted member is not asked to consent meanwhile.
 */
function gateFields(
  reconsentRequired: boolean,
  restriction: ResolvedAccountRestriction | null,
): { reconsentRequired?: true; restriction?: AccountRestriction } {
  if (restriction) return { restriction: toAccountRestriction(restriction) };
  return reconsentRequired ? { reconsentRequired: true } : {};
}
