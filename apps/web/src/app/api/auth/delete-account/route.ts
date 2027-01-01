import type { NextRequest } from 'next/server';
import {
  accountDeletionFormSchema,
  accountDeletionRequestAcceptedSchema,
  requestAccountDeletionSchema,
} from '@repo/account-contract';
import { forwardBffRequest, forwardValidatedBffRequest } from '@/app/api/_bff/forward';
import {
  buildJsonResponse,
  clearAuthCookie,
  parseStrictJsonRequest,
  pickAuthMutationResponseBody,
} from '@/app/api/_bff/auth';

// What the page asks before its question (`GET /api/users/me/delete`): whether a note is taken with the reason.
export async function GET(request: NextRequest) {
  const response = await forwardValidatedBffRequest({
    request,
    operation: 'account.delete.form',
    method: 'GET',
    path: '/api/users/me/delete',
    authenticated: true,
    responseSchema: accountDeletionFormSchema,
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

// Account deletion (`POST /api/users/me/delete`): only the re-entered password goes upstream, with the reason for
// leaving when the member chose one and what they wrote with it. A refusal passes only the safe error fields, like the other auth routes. Once the
// API accepts the deletion (a 2xx answer) the auth cookies are cleared, also when the accepted body is not the
// contract: the account is gone either way.
export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    requestAccountDeletionSchema,
    'INVALID_ACCOUNT_DELETION_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const forwarded = await forwardBffRequest({
    request,
    operation: 'account.delete',
    method: 'POST',
    path: '/api/users/me/delete',
    authenticated: true,
    bodyMode: 'json',
    body: JSON.stringify(parsed.data),
  });
  const json = await readForwardedJson(forwarded);
  if (!forwarded.ok) {
    return buildJsonResponse(forwarded, pickAuthMutationResponseBody(json));
  }

  const accepted = accountDeletionRequestAcceptedSchema.safeParse(json);
  const response = accepted.success
    ? buildJsonResponse(forwarded, accepted.data)
    : buildJsonResponse(new Response(null, { status: 502 }), {
        success: false,
        code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
      });
  clearAuthCookie(response);
  return response;
}

async function readForwardedJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const json: unknown = await response.json();
    return typeof json === 'object' && json !== null && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
