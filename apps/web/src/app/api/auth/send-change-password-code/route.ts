import type { NextRequest } from 'next/server';
import {
  buildJsonResponse,
  clearVerificationGrantCookie,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  pickAuthMutationResponseBody,
  recordAuthMutationRequestInspection,
} from '@/app/api/_bff/auth';

// Mails the email-code password change's code to the signed-in member's own address (`POST
// /auth/send-change-password-code`, AU-R157). The API reads the address from the session, so nothing but the access
// token goes up. A new code ends the change grant of an earlier one; a refusal passes only the safe error fields.
export async function POST(request: NextRequest) {
  recordAuthMutationRequestInspection(request);
  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/send-change-password-code',
    undefined,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
    },
    { requestHeaders: request.headers },
  );

  const nextResponse = buildJsonResponse(response, pickAuthMutationResponseBody(json));
  clearVerificationGrantCookie(nextResponse, 'change-password');
  return nextResponse;
}
