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
    ...(options.reconsentRequired === undefined
      ? {}
      : { reconsentRequired: options.reconsentRequired }),
  };
}

export function toAuthenticatedSessionResult(
  user: AuthenticatedSessionUser,
  reconsentRequired: boolean,
): ApiSessionResponse {
  return {
    authenticated: true,
    user,
    reconsentRequired,
  };
}
