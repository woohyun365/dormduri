import type {
  ActiveLegalDocumentsBundleResponse,
  SignupLegalAcceptances,
} from '@repo/legal-contract';

/** The three things signup asks to agree to, in the order the step lists them. */
export const SIGNUP_CONSENT_ITEMS = ['age', 'terms', 'collection'] as const;
export type SignupConsentItem = (typeof SIGNUP_CONSENT_ITEMS)[number];
export type SignupConsentChecks = Readonly<Record<SignupConsentItem, boolean>>;

export interface SignupConsent {
  readonly checks: SignupConsentChecks;
  /** The document versions the checks were given for, known once the documents were read. */
  readonly acceptances: SignupLegalAcceptances | null;
}

export const NO_CONSENT_CHECKS: SignupConsentChecks = {
  age: false,
  terms: false,
  collection: false,
};
export const ALL_CONSENT_CHECKS: SignupConsentChecks = { age: true, terms: true, collection: true };
export const EMPTY_SIGNUP_CONSENT: SignupConsent = {
  checks: NO_CONSENT_CHECKS,
  acceptances: null,
};

export function firstUncheckedConsent(checks: SignupConsentChecks): SignupConsentItem | null {
  return SIGNUP_CONSENT_ITEMS.find((item) => !checks[item]) ?? null;
}

export function acceptancesOf(bundle: ActiveLegalDocumentsBundleResponse): SignupLegalAcceptances {
  return {
    termsVersionId: bundle.termsOfService.id,
    personalDataConsentVersionId: bundle.personalDataCollectionUseConsent.id,
    ageNoticeVersionId: bundle.age14OrAboveNotice.id,
    privacyPolicyVersionIdShown: bundle.privacyPolicy.id,
  };
}

function sameVersions(left: SignupLegalAcceptances, right: SignupLegalAcceptances): boolean {
  return (
    left.termsVersionId === right.termsVersionId &&
    left.personalDataConsentVersionId === right.personalDataConsentVersionId &&
    left.ageNoticeVersionId === right.ageNoticeVersionId &&
    left.privacyPolicyVersionIdShown === right.privacyPolicyVersionIdShown
  );
}

/**
 * The consent after the documents were read (again): the checks stay only for the same versions. A check given for a
 * version that is no longer in effect is not an agreement to the new one (legal-basis LB-R11).
 */
export function consentForDocuments(
  consent: SignupConsent,
  bundle: ActiveLegalDocumentsBundleResponse,
): SignupConsent {
  const acceptances = acceptancesOf(bundle);
  const changed = consent.acceptances !== null && !sameVersions(consent.acceptances, acceptances);
  return { checks: changed ? NO_CONSENT_CHECKS : consent.checks, acceptances };
}
