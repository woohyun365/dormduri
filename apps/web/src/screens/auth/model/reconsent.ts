import { AUTH_ACCOUNT_RESTRICTED_CODE } from '@repo/account-contract';
import type { LegalPendingConsent } from '@repo/legal-contract';
import { AUTH_ARRIVAL_PATH } from './arrival';
import { normalizeLoginRedirectTarget } from './loginRedirect';
import { waitFailure, type SubmitFailure } from '../../ui/model/submitResult';

// The reconsent gate (docs/policies/authentication.md AU-R156, legal-basis.md LB-R11): a member who owes consent to a
// document in effect reaches only the reconsent screen, logout and leaving the service until they agree to every
// document they owe. The screen agrees to the versions the service answered (`document.id`), all at once.

export const RECONSENT_PATH = '/reconsent';

/** The documents owed, as the controller read them. */
export type ReconsentDocuments =
  | { readonly status: 'loading' | 'slow' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly pending: readonly LegalPendingConsent[] };

/** Which owed versions the member checked, by version id. */
export type ReconsentChecks = Readonly<Record<string, boolean>>;

/** The version the member has not checked yet, first on the screen, or null when every one is checked. */
export function firstUncheckedConsent(
  pending: readonly LegalPendingConsent[],
  checks: ReconsentChecks,
): string | null {
  return pending.find(({ document }) => checks[document.id] !== true)?.document.id ?? null;
}

/** The checks of the versions still owed, after the service answered a new list. */
export function keepOwedChecks(
  pending: readonly LegalPendingConsent[],
  checks: ReconsentChecks,
): ReconsentChecks {
  return Object.fromEntries(
    pending.flatMap(({ document }) => (checks[document.id] ? [[document.id, true]] : [])),
  );
}

/**
 * Where the reconsent screen sends a member once nothing is owed: the address's `next` under the login's rules, the
 * arrival screen otherwise. `next` never names the reconsent screen itself, which would send the member back here.
 */
export function reconsentReturnTarget(next: string | null | undefined): string {
  const target = normalizeLoginRedirectTarget(next);
  return target === RECONSENT_PATH || target.startsWith(`${RECONSENT_PATH}/`)
    ? AUTH_ARRIVAL_PATH
    : target;
}

/** The reconsent screen's address that brings the member to `target` afterwards (the login's result). */
export function reconsentPathFor(target: string): string {
  const next = reconsentReturnTarget(target);
  return next === AUTH_ARRIVAL_PATH
    ? RECONSENT_PATH
    : `${RECONSENT_PATH}?${new URLSearchParams({ next })}`;
}

/** A refused consent request, as the controller received it. */
export type ReconsentRefusal = {
  readonly status: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;
};

/**
 * Where a refused consent leaves the member: on the screen with the documents read again because a version changed
 * (`stale`, LB-R11), at the login screen because the session ended (`signed-out`), at the restriction's page because the
 * account was suspended or banned meanwhile (`restricted`, AU-R164), or on the screen for another try.
 */
export type ReconsentFailure =
  | SubmitFailure
  | { readonly kind: 'stale' }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'restricted' };

export const LEGAL_CONSENT_STALE_CODE = 'LEGAL_CONSENT_STALE';

export function mapReconsentRefusal(refusal: ReconsentRefusal): ReconsentFailure {
  if (refusal.status === 401) return { kind: 'signed-out' };
  if (refusal.code === AUTH_ACCOUNT_RESTRICTED_CODE) return { kind: 'restricted' };
  if (refusal.code === LEGAL_CONSENT_STALE_CODE) return { kind: 'stale' };
  if (refusal.status === 429) return waitFailure('throttled', refusal.retryAfterSeconds);
  return { kind: 'server' };
}
