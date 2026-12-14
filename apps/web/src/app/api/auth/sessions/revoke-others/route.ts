import type { NextRequest } from 'next/server';
import { authSessionRevokeOthersResponseSchema } from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  pickAuthMutationResponseBody,
  recordAuthMutationRequestInspection,
} from '@/app/api/_bff/auth';

// Ends every other device of the signed-in member at once (`POST /auth/sessions/revoke-others`), keeping this one. The
// API knows the requesting session from the access token, so nothing but the token goes up. A success body must be the
// contract (how many ended, zero included); a refusal passes only the safe error fields.
export async function POST(request: NextRequest) {
  recordAuthMutationRequestInspection(request);
  const token = getAuthTokenCookie(request);
  const { response, json, failureKind } = await forwardAuthRequest(
    'POST',
    '/auth/sessions/revoke-others',
    undefined,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
    },
    { requestHeaders: request.headers },
  );

  if (failureKind || !response.ok) {
    return buildJsonResponse(response, pickAuthMutationResponseBody(json));
  }

  const parsed = authSessionRevokeOthersResponseSchema.safeParse(json);
  if (!parsed.success) {
    return buildJsonResponse(new Response(null, { status: 502 }), {
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
  }
  return buildJsonResponse(response, parsed.data);
}
