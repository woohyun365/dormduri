import { describe, expect, it } from 'vitest';
import { isOpenWhileRestricted, RESTRICTED_PATH, restrictedTargetFor } from './restricted';

// The pages a suspended or banned member may open (docs/policies/authentication.md AU-R164): the restriction and the
// withdrawal request, the help center with their inquiries, the notices, and one measure on them.
describe('the pages open while restricted', () => {
  it.each([
    '/restricted',
    '/restricted/withdrawal',
    '/support',
    '/support/faq?category=SEASON',
    '/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=e3',
    '/notices/n1',
    '/account/records/measures/sanction.e1',
  ])('leaves %s to the member', (address) => {
    expect(isOpenWhileRestricted(address)).toBe(true);
    expect(restrictedTargetFor(address)).toBe(address);
  });

  it.each([
    '/account',
    '/account/records',
    '/account/records/reports/r1',
    '/account/records/measures',
    '/account/records/measures/e1/more',
    '/account/delete',
    '/main',
    '/me',
    '/notifications',
    '/settings',
    '/supporters',
    '/restricted-area',
    '/reconsent?next=%2Fsupport',
  ])('sends %s to the restriction', (address) => {
    expect(isOpenWhileRestricted(address)).toBe(false);
    expect(restrictedTargetFor(address)).toBe(RESTRICTED_PATH);
  });
});
