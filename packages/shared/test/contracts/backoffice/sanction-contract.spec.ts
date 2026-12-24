import { describe, expect, it } from 'vitest';
import { restrictedWithdrawalRequestSchema } from '@repo/shared/backoffice';

describe('backoffice restricted withdrawal contract', () => {
  const reason = 'asked on 24 December';

  it('takes the ticket or the address the member asked with, and trims it', () => {
    expect(restrictedWithdrawalRequestSchema.parse({ ticketId: ' ticket-1 ', reason })).toEqual({
      ticketId: 'ticket-1',
      reason,
    });
    expect(
      restrictedWithdrawalRequestSchema.parse({ email: ' member@school.test ', reason }),
    ).toEqual({ email: 'member@school.test', reason });
  });

  it.each([
    ['both', { ticketId: 'ticket-1', email: 'member@school.test', reason }],
    ['neither', { reason }],
    ['a blank ticket', { ticketId: ' ', reason }],
    ['no reason', { ticketId: 'ticket-1' }],
  ])('refuses %s', (_, request) => {
    expect(restrictedWithdrawalRequestSchema.safeParse(request).success).toBe(false);
  });
});
