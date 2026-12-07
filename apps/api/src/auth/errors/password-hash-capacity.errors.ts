import { AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE } from '@repo/account-contract';
import { authErrors } from './auth.errors.js';

// HTTP mapping for a credential command result that reports password hash capacity rejection. Auth
// credential routes and the account-lifecycle signup route share it.
export function throwIfPasswordHashCapacityUnavailable(result: {
  success: boolean;
  code?: string;
  retryAfterSeconds?: number;
}): void {
  if (!result.success && result.code === AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE) {
    throw authErrors.passwordHashCapacityUnavailable(result.retryAfterSeconds ?? 1);
  }
}
