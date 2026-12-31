import { accountWithdrawalCancelledSchema } from '@repo/account-contract';
import type { NextRequest } from 'next/server';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';

/** A restricted member takes the open requests to withdraw back. */
export async function POST(request: NextRequest) {
  return forwardValidatedBffRequest({
    request,
    method: 'POST',
    path: '/api/users/me/withdrawal-request/cancel',
    operation: 'user.withdrawal_request.cancel',
    authenticated: true,
    responseSchema: accountWithdrawalCancelledSchema,
  });
}
