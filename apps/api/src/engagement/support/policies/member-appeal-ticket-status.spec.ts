import { memberAppealTicketStatusSchema } from '@repo/safety-contract';
import { supportTicketStatusSchema } from '@repo/shared/support';
import { describe, expect, it } from 'vitest';

// The safety contract repeats the support ticket status values for the member's appeal ticket because it does not
// import @repo/shared. A report or notice detail parses strictly, so a status the support API adds must reach both.
describe('member appeal ticket status', () => {
  it('has exactly the support ticket status values', () => {
    expect(memberAppealTicketStatusSchema.options).toEqual(supportTicketStatusSchema.options);
  });
});
