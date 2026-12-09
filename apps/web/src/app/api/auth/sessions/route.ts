import type { NextRequest } from 'next/server';
import { authSessionListResponseSchema } from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  pickAuthMutationResponseBody,
} from '@/app/api/_bff/auth';

// The signed-in member's device list (`GET /auth/sessions`). A success body must be the list contract; a refusal
// passes only the safe error fields.
export async function GET(request: NextRequest) {
  const token = getAuthTokenCookie(request);
  const { response, json, failureKind } = await forwardAuthRequest(
    'GET',
    '/auth/sessions',
    undefined,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
      signal: request.signal,
    },
    { requestHeaders: request.headers },
  );

  if (failureKind || !response.ok) {
    return buildJsonResponse(response, pickAuthMutationResponseBody(json));
  }

  const parsed = authSessionListResponseSchema.safeParse(json);
  if (!parsed.success) {
    return buildJsonResponse(new Response(null, { status: 502 }), {
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
  }
  return buildJsonResponse(response, parsed.data);
}
