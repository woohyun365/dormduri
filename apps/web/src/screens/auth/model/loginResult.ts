import {
  AUTH_ACCOUNT_RESTRICTED_CODE,
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  accountRestrictionSchema,
  type LoginResponse,
} from '@repo/account-contract';
import { loginCopy } from './loginCopy';
import type { LoginUiErrorState } from './loginForm';

export const LOGIN_NETWORK_ERROR_MESSAGE = loginCopy.network;
export const LOGIN_SERVER_ERROR_MESSAGE = loginCopy.server;

function isPositiveSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

// The service names each login failure by code (@repo/account-contract `LoginResponse`). Only its own answer says the
// typed email or password is wrong, that the login is held or that the account is restricted; anything else (a
// maintenance page, a closed path, an answer without a known code) is not the member's mistake and gets the server
// sentence (Owner 2026-12-12).
export function mapLoginResponseToErrorState(
  response: LoginResponse,
  submittedEmail: string,
): LoginUiErrorState | null {
  if (response.success) return null;

  if (response.locked === true && isPositiveSeconds(response.remainingSeconds)) {
    return {
      status: 'locked',
      message: loginCopy.locked,
      lockedEmail: submittedEmail,
      remainingSeconds: Math.ceil(response.remainingSeconds),
    };
  }

  if (
    response.code === AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE &&
    isPositiveSeconds(response.retryAfterSeconds)
  ) {
    return {
      status: 'capacity',
      message: loginCopy.capacity,
      retryAfterSeconds: Math.ceil(response.retryAfterSeconds),
    };
  }

  if (response.code === 'TOO_MANY_REQUESTS' && isPositiveSeconds(response.retryAfterSeconds)) {
    return {
      status: 'throttled',
      message: loginCopy.throttled,
      retryAfterSeconds: Math.ceil(response.retryAfterSeconds),
    };
  }

  // A suspended or banned account learns of it only with the right password; a wrong one is the line below (AU-R40).
  // The browser client passes the restriction on as the BFF sent it, so it is read here through the contract: the code
  // without a restriction the contract knows is not told as one.
  if (
    response.code === AUTH_ACCOUNT_RESTRICTED_CODE &&
    accountRestrictionSchema.safeParse(response.restriction).success
  ) {
    return { status: 'restricted', message: loginCopy.restricted };
  }

  if (response.code === 'AUTH_INVALID_CREDENTIALS') {
    return {
      status: 'invalid',
      message: loginCopy.invalidCredentials,
    };
  }

  return {
    status: 'server-error',
    message: LOGIN_SERVER_ERROR_MESSAGE,
  };
}

export function mapLoginThrownErrorToErrorState(): LoginUiErrorState {
  return {
    status: 'network-error',
    message: LOGIN_NETWORK_ERROR_MESSAGE,
  };
}
