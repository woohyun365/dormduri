import {
  AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
} from '@repo/account-contract';
import { waitFailure, type SubmitFailure } from '../../ui/model/submitResult';
import {
  isReconsentRefusal,
  isRestrictedRefusal,
  isSignedOutRefusal,
  type AccountRefusal,
} from './accountRefusal';

export type PasswordChangeField = 'currentPassword' | 'password' | 'passwordConfirm';

/**
 * How the member proves the change: the current password, or a code mailed to the account's own address for a member
 * who does not know it (AU-R157).
 */
export type PasswordChangeMode = 'current' | 'email';

/**
 * Where a refused password change leaves the member: at the current password (`current-invalid`, no lock and no
 * logout), at the new password with the service's reason (`refused`: the policy or the same password), before the
 * login again because the session behind the change no longer counts (`reauthenticate`), at the reconsent screen
 * (`reconsent`, AU-R156), at the restriction's page (`restricted`, AU-R164), back at a new code because the email-code change's proof is gone (`restart`: expired, used
 * or of an earlier code), or on the screen for another try.
 */
export type PasswordChangeFailure =
  | SubmitFailure
  | { readonly kind: 'current-invalid' }
  | { readonly kind: 'refused'; readonly newPassword: string }
  | { readonly kind: 'reauthenticate' }
  | { readonly kind: 'reconsent' }
  | { readonly kind: 'restricted' }
  | { readonly kind: 'restart' };

const REAUTHENTICATION_REQUIRED_CODE = 'AUTH_REAUTHENTICATION_REQUIRED';
const CURRENT_PASSWORD_INVALID_CODE = 'AUTH_CURRENT_PASSWORD_INVALID';
const CHANGE_PASSWORD_THROTTLED_CODE = 'AUTH_CHANGE_PASSWORD_THROTTLED';

export function mapPasswordChangeRefusal(refusal: AccountRefusal): PasswordChangeFailure {
  if (isRestrictedRefusal(refusal)) return { kind: 'restricted' };
  if (isReconsentRefusal(refusal)) return { kind: 'reconsent' };
  if (isSignedOutRefusal(refusal) || refusal.code === REAUTHENTICATION_REQUIRED_CODE) {
    return { kind: 'reauthenticate' };
  }
  if (refusal.code === CURRENT_PASSWORD_INVALID_CODE) return { kind: 'current-invalid' };
  if (refusal.code === AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE) return { kind: 'restart' };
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

/**
 * The account's address as the email-code change shows it: the first letters of the name before `@` (one for a
 * name of three letters or fewer) and the whole domain, so the member knows which mailbox to open without the screen
 * spelling the address out. Something without `@` is hidden whole.
 */
export function maskAccountEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '****';
  const name = email.slice(0, at);
  const shown = name.length <= 3 ? 1 : 2;
  return `${name.slice(0, shown)}****${email.slice(at)}`;
}
