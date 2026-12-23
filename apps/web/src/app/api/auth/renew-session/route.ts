import type { NextRequest } from 'next/server';
import { renewSessionResponseSchema } from '@repo/account-contract';
import { AUTH_SESSION_STALE_RETRY_HEADER } from '@/auth/model/session-resolution.constants';
import {
  buildJsonResponse,
  clearAuthCookie,
  forwardAuthRequest,
  getAuthRenewalTokenCookie,
  getAuthTokenCookie,
  getForwardHeaders,
  recordAuthMutationRequestInspection,
  setAuthTransportCookies,
} from '@/app/api/_bff/auth';

export async function POST(request: NextRequest) {
  recordAuthMutationRequestInspection(request);
  const renewalToken = getAuthRenewalTokenCookie(request);
  if (!renewalToken) {
    const nextResponse = buildJsonResponse(new Response('{}', { status: 200 }), {
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
    // A request without a login cookie has none to clear, so the answer undoes no login made elsewhere.
    if (getAuthTokenCookie(request)) {
      clearAuthCookie(nextResponse);
    }
    return nextResponse;
  }

  const { response, json } = await forwardAuthRequest(
    'POST',
    '/auth/renew-session',
    { renewalToken },
    {
      headers: getForwardHeaders(request),
    },
    { requestHeaders: request.headers, responseSchema: renewSessionResponseSchema },
  );

  const nextResponse = buildJsonResponse(response, {
    success: json.success,
    error: json.error,
    code: json.code,
    userActionable: json.userActionable,
    retryAfterSeconds: json.retryAfterSeconds,
    retryAfterMilliseconds: json.retryAfterMilliseconds,
  });

  if (
    json.success === true &&
    typeof json.accessToken === 'string' &&
    typeof json.renewalToken === 'string' &&
    typeof json.rememberMe === 'boolean'
  ) {
    setAuthTransportCookies(nextResponse, {
      accessToken: json.accessToken,
      renewalToken: json.renewalToken,
      rememberMe: json.rememberMe,
    });
    return nextResponse;
  }

  if (
    json.success === false &&
    json.code === 'AUTH_SESSION_RENEWAL_STALE' &&
    typeof json.retryAfterMilliseconds === 'number'
  ) {
    nextResponse.headers.set(AUTH_SESSION_STALE_RETRY_HEADER, String(json.retryAfterMilliseconds));
    return nextResponse;
  }

  // Only the service's answer that this renewal is over clears the login cookies (AU-R25). A request limit, an
  // unreachable service or an answer the BFF could not read settles nothing, so the cookies stay (AU-R26).
  if (
    json.success === false &&
    (json.code === 'AUTH_SESSION_RENEWAL_REQUIRED' || json.code === 'AUTH_SESSION_RENEWAL_REUSED')
  ) {
    clearAuthCookie(nextResponse);
  }
  return nextResponse;
}
