import type { LegalPendingConsent } from '@repo/legal-contract';
import { describe, expect, it } from 'vitest';
import {
  firstUncheckedConsent,
  keepOwedChecks,
  mapReconsentRefusal,
  reconsentPathFor,
  reconsentReturnTarget,
} from './reconsent';

const owed = (id: string) =>
  ({ kind: 'TERMS_OF_SERVICE', document: { id } }) as LegalPendingConsent;

describe('reconsent model', () => {
  it('comes back to the protected screen it was sent from, never to itself', () => {
    expect(reconsentPathFor('/main')).toBe('/reconsent?next=%2Fmain');
    expect(reconsentPathFor('/account/password')).toBe('/reconsent?next=%2Faccount%2Fpassword');
    const appeal = '/support/inquiries/new?category=APPEAL&appeal=REPORT_RESULT&related=r-1&faq=f1';
    expect(new URLSearchParams(reconsentPathFor(appeal).split('?')[1]).get('next')).toBe(appeal);
    expect(reconsentReturnTarget(appeal)).toBe(appeal);
    expect(reconsentPathFor('/account')).toBe('/reconsent');
    expect(reconsentPathFor('/reconsent')).toBe('/reconsent');
    expect(reconsentReturnTarget('https://example.com')).toBe('/account');
    expect(reconsentReturnTarget('/reconsent')).toBe('/account');
    expect(reconsentReturnTarget(null)).toBe('/account');
  });

  it('finds the first box left and keeps the checks of the versions still owed', () => {
    const pending = [owed('terms-2027'), owed('collection-2027')];
    expect(firstUncheckedConsent(pending, {})).toBe('terms-2027');
    expect(firstUncheckedConsent(pending, { 'terms-2027': true })).toBe('collection-2027');
    expect(
      firstUncheckedConsent(pending, { 'terms-2027': true, 'collection-2027': true }),
    ).toBeNull();
    expect(
      keepOwedChecks([owed('collection-2027'), owed('terms-2028')], {
        'terms-2027': true,
        'collection-2027': true,
      }),
    ).toEqual({ 'collection-2027': true });
  });

  it('reads a refused consent', () => {
    expect(mapReconsentRefusal({ status: 401 })).toEqual({ kind: 'signed-out' });
    expect(mapReconsentRefusal({ status: 409, code: 'LEGAL_CONSENT_STALE' })).toEqual({
      kind: 'stale',
    });
    expect(mapReconsentRefusal({ status: 429, retryAfterSeconds: 10 })).toEqual({
      kind: 'throttled',
      retryAfterSeconds: 10,
    });
    expect(mapReconsentRefusal({ status: 500 })).toEqual({ kind: 'server' });
  });
});
