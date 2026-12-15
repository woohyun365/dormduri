import type { NextRequest } from 'next/server';
import {
  changePasswordVerificationCodeRequestSchema,
  verifyChangePasswordCodeTransportResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getAuthTokenCookie,
  getForwardHeaders,
  parseStrictJsonRequest,
  pickAuthMutationResponseBody,
  setVerificationGrantCookie,
} from '@/app/api/_bff/auth';

// Checks the email-code password change's code (`POST /auth/verify-change-password-code`, AU-R157). The body is the
// code only. The change grant of a success goes into an httpOnly cookie the screen never reads; the browser gets its
// lifetime alone.
export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    changePasswordVerificationCodeRequestSchema,
    'INVALID_VERIFY_CHANGE_PASSWORD_CODE_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const token = getAuthTokenCookie(request);
  const { response, json, failureKind } = await forwardAuthRequest(
    'POST',
    '/auth/verify-change-password-code',
    parsed.data,
    {
      headers: getForwardHeaders(request, token ? { Authorization: `Bearer ${token}` } : undefined),
    },
    {
      requestHeaders: request.headers,
      responseSchema: verifyChangePasswordCodeTransportResponseSchema,
    },
  );

  if (failureKind) {
    return buildJsonResponse(response, pickAuthMutationResponseBody(json));
  }

  const nextResponse = buildJsonResponse(response, {
    ...pickAuthMutationResponseBody(json),
    grantExpiresInSeconds: json.grantExpiresInSeconds,
  });
  if (
    json.success === true &&
    typeof json.changePasswordGrant === 'string' &&
    typeof json.grantExpiresInSeconds === 'number'
  ) {
    setVerificationGrantCookie(
      nextResponse,
      'change-password',
      json.changePasswordGrant,
      json.grantExpiresInSeconds,
    );
  }

  return nextResponse;
}
