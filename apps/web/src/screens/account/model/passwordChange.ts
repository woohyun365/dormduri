import { AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE } from '@repo/account-contract';
import { waitFailure, type SubmitFailure } from '../../ui/model/submitResult';
import { isReconsentRefusal, isSignedOutRefusal, type AccountRefusal } from './accountRefusal';

export type PasswordChangeField = 'currentPassword' | 'password' | 'passwordConfirm';

/**
 * Where a refused password change leaves the member: at the current password (`current-invalid`, no lock and no logout,
 * VP-17), at the new password with the service's reason (`refused`: the policy or the same password), before the
 * login again because the session behind the change no longer counts (`reauthenticate`, VP-20), at the reconsent screen
 * (`reconsent`, AU-R156), or on the screen for another try.
 */
export type PasswordChangeFailure =
  | SubmitFailure
  | { readonly kind: 'current-invalid' }
  | { readonly kind: 'refused'; readonly newPassword: string }
  | { readonly kind: 'reauthenticate' }
  | { readonly kind: 'reconsent' };

const REAUTHENTICATION_REQUIRED_CODE = 'AUTH_REAUTHENTICATION_REQUIRED';
const CURRENT_PASSWORD_INVALID_CODE = 'AUTH_CURRENT_PASSWORD_INVALID';
const CHANGE_PASSWORD_THROTTLED_CODE = 'AUTH_CHANGE_PASSWORD_THROTTLED';

export function mapPasswordChangeRefusal(refusal: AccountRefusal): PasswordChangeFailure {
  if (isReconsentRefusal(refusal)) return { kind: 'reconsent' };
  if (isSignedOutRefusal(refusal) || refusal.code === REAUTHENTICATION_REQUIRED_CODE) {
    return { kind: 'reauthenticate' };
  }
  if (refusal.code === CURRENT_PASSWORD_INVALID_CODE) return { kind: 'current-invalid' };
  if (refusal.code === AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE) {
    return waitFailure('capacity', refusal.retryAfterSeconds);
  }
  if (refusal.code === CHANGE_PASSWORD_THROTTLED_CODE || refusal.status === 429) {
    return waitFailure('throttled', refusal.retryAfterSeconds);
  }
  // The policy (AUTH_PASSWORD_POLICY_VIOLATION, which also checks the nickname) and the same password
  // (AUTH_PASSWORD_UNCHANGED) say why at the field.
  const newPassword = refusal.fieldErrors?.newPassword;
  if (newPassword) return { kind: 'refused', newPassword };
  return { kind: 'server' };
}
