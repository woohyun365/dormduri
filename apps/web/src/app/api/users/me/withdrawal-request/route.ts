import {
  accountWithdrawalRequestedSchema,
  requestAccountWithdrawalSchema,
} from '@repo/account-contract';
import type { NextRequest } from 'next/server';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { buildSafeBffErrorResponse } from '@/app/api/_bff/security';

/** A restricted member's request to withdraw: only the re-entered password goes upstream, and no answer carries it. */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  const parsedBody = requestAccountWithdrawalSchema.safeParse(body);
  if (!parsedBody.success) {
    return buildSafeBffErrorResponse('BFF_REQUEST_BODY_INVALID', 400);
  }

  return forwardValidatedBffRequest({
    request,
    method: 'POST',
    path: '/api/users/me/withdrawal-request',
    operation: 'user.withdrawal_request.send',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsedBody.data),
    responseSchema: accountWithdrawalRequestedSchema,
  });
}
