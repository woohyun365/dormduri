import { AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE } from '@repo/account-contract';
import { waitFailure, type SubmitFailure } from '../../ui/model/submitResult';
import { isRestrictedRefusal, isSignedOutRefusal, type AccountRefusal } from './accountRefusal';

/**
 * Where a refused deletion leaves the member: at the password with its reason (`wrong-password`), before the box that
 * says a member in a season cannot leave now, with the field and the button off (`season-blocked`, 409, Owner
 * 2026-12-09), on the screen that says the account is gone (`gone`: an earlier request already removed it, or the
 * service accepted this one and only its answer was not the contract, when the BFF clears the cookies all the same),
 * at the login screen (`signed-out`), at the restriction's page because a suspended or banned member asks the operators
 * instead (`restricted`, AU-R164), with a box that says an operator's check account cannot leave (`synthetic`, 403,
 * Owner 2026-12-16; the field and the button stay as they are), or on the screen for another try. The reconsent gate lets this request through
 * (AU-R156), so a reconsent refusal is a server failure here.
 */
export type DeleteAccountFailure =
  | SubmitFailure
  | { readonly kind: 'wrong-password' }
  | { readonly kind: 'season-blocked' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'restricted' }
  | { readonly kind: 'synthetic' };

const PASSWORD_MISMATCH_CODE = 'ACCOUNT_DELETION_PASSWORD_MISMATCH';
const SEASON_BLOCKED_CODE = 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION';
const ALREADY_DELETED_CODE = 'ACCOUNT_ALREADY_DELETED';
// An accepted deletion whose answer was not the contract: the BFF's own check (502) and the client's (2xx). A refusal
// whose body was not JSON (`BFF_RESPONSE_INVALID`, a proxy's 502 page) did not delete anything and stays a failure.
const ACCEPTED_UNREADABLE_CODES = new Set([
  'BFF_UPSTREAM_SCHEMA_MISMATCH',
  'BFF_ACCEPTED_ANSWER_INVALID',
]);

export function mapDeleteAccountRefusal(refusal: AccountRefusal): DeleteAccountFailure {
  if (refusal.code === PASSWORD_MISMATCH_CODE) return { kind: 'wrong-password' };
  if (refusal.code === SEASON_BLOCKED_CODE) return { kind: 'season-blocked' };
  if (refusal.code === ALREADY_DELETED_CODE) return { kind: 'gone' };
  if (isRestrictedRefusal(refusal)) return { kind: 'restricted' };
  if (refusal.code === AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE) return { kind: 'synthetic' };
  if (
    refusal.status === 502 &&
    refusal.code !== undefined &&
    ACCEPTED_UNREADABLE_CODES.has(refusal.code)
  ) {
    return { kind: 'gone' };
  }
  if (isSignedOutRefusal(refusal)) return { kind: 'signed-out' };
  if (refusal.status === 429) return waitFailure('throttled', refusal.retryAfterSeconds);
  if (refusal.status === 503) return waitFailure('capacity', refusal.retryAfterSeconds);
  return { kind: 'server' };
}
