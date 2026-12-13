import { describe, expect, it } from 'vitest';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import {
  ALL_CONSENT_CHECKS,
  EMPTY_SIGNUP_CONSENT,
  NO_CONSENT_CHECKS,
  acceptancesOf,
  consentForDocuments,
  firstUncheckedConsent,
} from './signupConsent';

const bundle = seedActiveLegalDocumentsBundle();
const agreed = { checks: ALL_CONSENT_CHECKS, acceptances: acceptancesOf(bundle) };

describe('signup consent', () => {
  it('finds the first item left in the order the step lists them', () => {
    expect(firstUncheckedConsent(NO_CONSENT_CHECKS)).toBe('age');
    expect(firstUncheckedConsent({ ...ALL_CONSENT_CHECKS, collection: false })).toBe('collection');
    expect(firstUncheckedConsent(ALL_CONSENT_CHECKS)).toBeNull();
  });

  it('takes the versions of the documents read first', () => {
    expect(consentForDocuments(EMPTY_SIGNUP_CONSENT, bundle)).toEqual({
      checks: NO_CONSENT_CHECKS,
      acceptances: acceptancesOf(bundle),
    });
  });

  it('keeps the checks for the same versions', () => {
    expect(consentForDocuments(agreed, bundle)).toEqual(agreed);
  });

  it.each([
    'termsOfService',
    'personalDataCollectionUseConsent',
    'age14OrAboveNotice',
    'privacyPolicy',
  ] as const)('asks again for every item when %s has another version', (kind) => {
    const next = { ...bundle, [kind]: { ...bundle[kind], id: 'another-version' } };
    expect(consentForDocuments(agreed, next)).toEqual({
      checks: NO_CONSENT_CHECKS,
      acceptances: acceptancesOf(next),
    });
  });
});
