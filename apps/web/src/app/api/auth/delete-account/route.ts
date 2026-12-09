import type { NextRequest } from 'next/server';
import {
  accountDeletionRequestAcceptedSchema,
  requestAccountDeletionSchema,
} from '@repo/account-contract';
import { forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import { clearAuthCookie, parseStrictJsonRequest } from '@/app/api/_bff/auth';

// Account deletion (`POST /api/users/me/delete`): only the re-entered password goes upstream, and the auth cookies
// are cleared once the API accepts the deletion.
export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    requestAccountDeletionSchema,
    'INVALID_ACCOUNT_DELETION_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const response = await forwardValidatedBffRequest({
    request,
    operation: 'account.delete',
    method: 'POST',
    path: '/api/users/me/delete',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsed.data),
    responseSchema: accountDeletionRequestAcceptedSchema,
  });
  response.headers.set('Cache-Control', 'no-store');
  if (response.ok) {
    clearAuthCookie(response);
  }
  return response;
}
