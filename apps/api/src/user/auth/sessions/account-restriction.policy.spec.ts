import type { UserAccountStatus } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import { resolveAccountRestriction } from './account-restriction.policy.js';

const NOW = new Date('2026-12-12T03:00:00.000Z');
const LATER = new Date('2026-12-15T03:00:00.000Z');
const EARLIER = new Date('2026-12-12T02:59:00.000Z');

// One judgment for sign-in, session check and renewal (D-AST14, authentication AU-R40·AU-R46).
describe('account restriction policy', () => {
  it('restricts a suspension until its end time and one without an end', () => {
    expect(resolveAccountRestriction({ status: 'SUSPENDED', suspendedUntil: LATER }, NOW)).toEqual({
      status: 'SUSPENDED',
      suspendedUntil: LATER,
    });
    expect(resolveAccountRestriction({ status: 'SUSPENDED', suspendedUntil: null }, NOW)).toEqual({
      status: 'SUSPENDED',
      suspendedUntil: null,
    });
  });

  it('releases a suspension once its end time is reached by the clock', () => {
    expect(resolveAccountRestriction({ status: 'SUSPENDED', suspendedUntil: NOW }, NOW)).toBeNull();
    expect(
      resolveAccountRestriction({ status: 'SUSPENDED', suspendedUntil: EARLIER }, NOW),
    ).toBeNull();
  });

  it('restricts a ban whatever end time the row carries and never restricts an active account', () => {
    for (const suspendedUntil of [null, EARLIER, LATER]) {
      expect(resolveAccountRestriction({ status: 'BANNED', suspendedUntil }, NOW)).toEqual({
        status: 'BANNED',
      });
      expect(resolveAccountRestriction({ status: 'ACTIVE', suspendedUntil }, NOW)).toBeNull();
    }
  });

  it('fails closed on a status the judgment does not know instead of letting the account through', () => {
    const unknownStatus = 'UNDER_REVIEW' as unknown as UserAccountStatus;

    expect(() =>
      resolveAccountRestriction({ status: unknownStatus, suspendedUntil: null }, NOW),
    ).toThrow('Account status UNDER_REVIEW has no restriction judgment');
  });
});
