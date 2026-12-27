import { describe, expect, it } from 'vitest';
import { MEASURE_APPEAL_CATEGORIES as contract } from '@repo/shared/backoffice';
import { MEASURE_APPEAL_CATEGORIES } from '@repo/support-data-access';

// The screens read the contract's list and the decision the data access's: an appeal one of them leaves out would show
// a decision the API refuses, or none at all.
describe('the appeals that end with a decision', () => {
  it('are the same in the contract and in the data access', () => {
    expect([...contract]).toEqual([...MEASURE_APPEAL_CATEGORIES]);
  });
});
