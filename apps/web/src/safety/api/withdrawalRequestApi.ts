import {
  accountWithdrawalCancelledSchema,
  accountWithdrawalRequestedSchema,
  type AccountWithdrawalCancelled,
  type AccountWithdrawalRequested,
} from '@repo/account-contract';
import { signedInRequest, type AccountResult } from '@/auth/api';

const REQUEST = '/api/users/me/withdrawal-request';

/** A restricted member's request to withdraw, which becomes an inquiry, and taking it back until it is run. */
export const withdrawalRequestApi = {
  send: (password: string): Promise<AccountResult<AccountWithdrawalRequested>> =>
    signedInRequest(REQUEST, accountWithdrawalRequestedSchema, {
      method: 'POST',
      body: { password },
    }),

  cancel: (): Promise<AccountResult<AccountWithdrawalCancelled>> =>
    signedInRequest(`${REQUEST}/cancel`, accountWithdrawalCancelledSchema, { method: 'POST' }),
};
