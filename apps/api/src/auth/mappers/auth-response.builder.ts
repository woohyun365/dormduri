import type {
  AuthenticatedSessionUser,
  LoginResponse,
  ApiSessionResponse,
} from '@repo/account-contract';

export function toLoginSuccessResult(
  accessToken: string,
  user: AuthenticatedSessionUser,
  // Login reports the reconsent gate; signup leaves it out (a new member has just consented, and the signup
  // success contract is strict).
  options: { renewalToken: string; rememberMe: boolean; reconsentRequired?: boolean },
): LoginResponse {
  return {
    success: true,
    accessToken,
    renewalToken: options.renewalToken,
    rememberMe: options.rememberMe,
    user,
    ...reconsentField(options.reconsentRequired === true),
  };
}

export function toAuthenticatedSessionResult(
  user: AuthenticatedSessionUser,
  reconsentRequired: boolean,
): ApiSessionResponse {
  return {
    authenticated: true,
    user,
    ...reconsentField(reconsentRequired),
  };
}

/**
 * The reconsent field goes out only while the member owes reconsent (AU-R156). A Web build from before the field
 * parses these responses with strict schemas, so a member who owes nothing gets the response it already knows.
 */
function reconsentField(reconsentRequired: boolean): { reconsentRequired?: true } {
  return reconsentRequired ? { reconsentRequired: true } : {};
}
