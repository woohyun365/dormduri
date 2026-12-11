import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  type LoginResponse,
} from '@repo/account-contract';
import { loginCopy } from './loginCopy';
import type { LoginUiErrorState } from './loginForm';

export const LOGIN_NETWORK_ERROR_MESSAGE = loginCopy.network;
export const LOGIN_SERVER_ERROR_MESSAGE = loginCopy.server;

function isPositiveSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isServerSafeLoginCode(code: unknown): boolean {
  return (
    code === 'INVALID_LOGIN_REQUEST' ||
    code === 'AUTH_SERVICE_UNAVAILABLE' ||
    code === AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE ||
    code === 'BFF_RESPONSE_INVALID' ||
    (typeof code === 'string' && code.startsWith('BFF_UPSTREAM_'))
  );
}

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

  if (isPositiveSeconds(response.retryAfterSeconds)) {
    return {
      status: 'throttled',
      message: loginCopy.throttled,
      retryAfterSeconds: Math.ceil(response.retryAfterSeconds),
    };
  }

  if (isServerSafeLoginCode(response.code)) {
    return {
      status: 'server-error',
      message: LOGIN_SERVER_ERROR_MESSAGE,
    };
  }

  return {
    status: 'invalid',
    message: loginCopy.invalidCredentials,
  };
}

export function mapLoginThrownErrorToErrorState(): LoginUiErrorState {
  return {
    status: 'network-error',
    message: LOGIN_NETWORK_ERROR_MESSAGE,
  };
}
