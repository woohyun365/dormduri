import type { NextRequest } from 'next/server';
import { AUTH_SESSION_ID_INVALID_CODE, authSessionIdSchema } from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  pickAuthMutationResponseBody,
  recordAuthMutationRequestInspection,
} from '@/app/api/_bff/auth';

type SessionRouteContext = { params: Promise<{ sessionId: string }> };

// Ends another device of the signed-in member (`DELETE /auth/sessions/:sessionId`). Only a session id reaches the
// API path: anything else is refused here, so no other value is joined into the upstream path.
export async function DELETE(request: NextRequest, context: SessionRouteContext) {
  recordAuthMutationRequestInspection(request);
  const { sessionId } = await context.params;
  const parsedId = authSessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return buildJsonResponse(new Response(null, { status: 400 }), {
      success: false,
      code: AUTH_SESSION_ID_INVALID_CODE,
      userActionable: false,
    });
  }

  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'DELETE',
    `/auth/sessions/${parsedId.data}`,
    undefined,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
    },
    { requestHeaders: request.headers, operation: 'auth.session.revoke' },
  );

  return buildJsonResponse(response, pickAuthMutationResponseBody(json));
}
