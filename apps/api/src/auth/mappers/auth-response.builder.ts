import type {
  AuthenticatedSessionUser,
  LoginResponse,
  ApiSessionResponse,
} from '@repo/account-contract';

export function toLoginSuccessResult(
  accessToken: string,
  user: AuthenticatedSessionUser,
  options: { renewalToken: string; rememberMe: boolean },
): LoginResponse {
  return {
    success: true,
    accessToken,
    renewalToken: options.renewalToken,
    rememberMe: options.rememberMe,
    user,
  };
}

export function toAuthenticatedSessionResult(user: AuthenticatedSessionUser): ApiSessionResponse {
  return {
    authenticated: true,
    user,
  };
}
