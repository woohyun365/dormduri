import type { NextRequest } from 'next/server';
import {
  AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
  AUTH_VERIFICATION_GRANT_HEADER,
  changePasswordWithEmailCodeRequestSchema,
  changePasswordWithEmailCodeResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  clearVerificationGrantCookie,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  getVerificationGrantCookie,
  parseStrictJsonRequest,
  pickAuthMutationResponseBody,
  setAuthTransportCookies,
} from '@/app/api/_bff/auth';

// The email-code password change (`POST /auth/change-password/email-code`, AU-R157): the new password in the body, the
// change grant from its cookie as the grant header. A success's new session becomes the login cookies and never the
// browser's JSON (AU-R69); the grant is spent, as it is when the change has to start again with a new code. A refused
// new password keeps the grant so the member can fix it and send again.
export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    changePasswordWithEmailCodeRequestSchema,
    'INVALID_CHANGE_PASSWORD_EMAIL_CODE_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const token = getAuthTokenCookie(request);
  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/change-password/email-code',
    parsed.data,
    {
      headers: getForwardHeaders(request, {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        [AUTH_VERIFICATION_GRANT_HEADER]:
          getVerificationGrantCookie(request, 'change-password') ?? undefined,
      }),
    },
    { requestHeaders: request.headers, responseSchema: changePasswordWithEmailCodeResponseSchema },
  );

  const nextResponse = buildJsonResponse(response, pickAuthMutationResponseBody(json));
  if (json.success === true && typeof json.accessToken === 'string') {
    setAuthTransportCookies(nextResponse, {
      accessToken: json.accessToken,
      rememberMe: json.rememberMe === true,
      renewalToken: typeof json.renewalToken === 'string' ? json.renewalToken : undefined,
    });
  }
  if (json.success === true || json.code === AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE) {
    clearVerificationGrantCookie(nextResponse, 'change-password');
  }
  return nextResponse;
}
