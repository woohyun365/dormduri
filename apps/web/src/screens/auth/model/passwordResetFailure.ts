import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_RESET_RESTART_REQUIRED_CODE,
  type ResetPasswordResponse,
} from '@repo/account-contract';
import { waitFailure, type SubmitFailure } from '../../ui/model/submitResult';

/**
 * Where a refused new password leaves the member: at the password field with the reason (`refused`), at the first step
 * because the code check no longer counts (`restart`), or on the same step for another try.
 */
export type PasswordResetFailure =
  | SubmitFailure
  | { readonly kind: 'refused'; readonly newPassword: string }
  | { readonly kind: 'restart' };

export function mapPasswordResetFailure(result: ResetPasswordResponse): PasswordResetFailure {
  if (result.code === AUTH_RESET_RESTART_REQUIRED_CODE) return { kind: 'restart' };
  if (result.code === AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE) {
    return waitFailure('capacity', result.retryAfterSeconds);
  }
  // The same password (AUTH_PASSWORD_UNCHANGED) and the password policy say why at the field.
  const newPassword = result.fieldErrors?.newPassword;
  if (newPassword) return { kind: 'refused', newPassword };
  return waitFailure('throttled', result.retryAfterSeconds);
}
