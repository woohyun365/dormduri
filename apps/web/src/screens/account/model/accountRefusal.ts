import { AUTH_ACCOUNT_RESTRICTED_CODE, AUTH_RECONSENT_REQUIRED_CODE } from '@repo/account-contract';

/** A refused account request, as the controller received it from the BFF. */
export type AccountRefusal = {
  readonly status: number;
  readonly code?: string;
  readonly fieldErrors?: Readonly<Record<string, string>>;
  readonly retryAfterSeconds?: number;
};

/** The reconsent gate refused the request (AU-R156): the member owes consent to a document in effect. */
export function isReconsentRefusal(refusal: AccountRefusal): boolean {
  return refusal.status === 403 && refusal.code === AUTH_RECONSENT_REQUIRED_CODE;
}

/** The account was suspended or banned and the request is not one its session may still make (AU-R164). */
export function isRestrictedRefusal(refusal: AccountRefusal): boolean {
  return refusal.status === 403 && refusal.code === AUTH_ACCOUNT_RESTRICTED_CODE;
}

/**
 * The session the request rode on is gone (logged out elsewhere, expired): the client asked the session check after the
 * 401 and it said signed out, so an access cookie that only expired never reaches here.
 */
export function isSignedOutRefusal(refusal: AccountRefusal): boolean {
  return refusal.status === 401;
}
