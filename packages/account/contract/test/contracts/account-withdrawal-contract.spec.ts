import { describe, expect, it } from 'vitest';
import {
  accountWithdrawalCancelledSchema,
  accountWithdrawalRequestedSchema,
  requestAccountWithdrawalSchema,
} from '@repo/account-contract';

describe('account withdrawal request contract', () => {
  it('비밀번호만 받는다', () => {
    expect(requestAccountWithdrawalSchema.parse({ password: ' as typed ' })).toEqual({
      password: ' as typed ',
    });
    for (const request of [{}, { password: '' }, { password: 'typed', body: '글' }]) {
      expect(requestAccountWithdrawalSchema.safeParse(request).success).toBe(false);
    }
  });

  it('요청은 문의 id만, 철회는 철회했다는 것만 답한다', () => {
    expect(accountWithdrawalRequestedSchema.safeParse({ ticketId: 'ticket-1' }).success).toBe(true);
    expect(
      accountWithdrawalRequestedSchema.safeParse({ ticketId: 'ticket-1', password: 'typed' })
        .success,
    ).toBe(false);
    expect(accountWithdrawalCancelledSchema.safeParse({ cancelled: true }).success).toBe(true);
    expect(accountWithdrawalCancelledSchema.safeParse({ cancelled: false }).success).toBe(false);
  });
});
