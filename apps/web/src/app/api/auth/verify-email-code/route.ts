import type { NextRequest } from 'next/server';
import {
  verificationCodeRequestSchema,
  verifySignupCodeTransportResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getForwardHeaders,
  parseStrictJsonRequest,
  pickAuthMutationResponseBody,
  setVerificationGrantCookie,
} from '@/app/api/_bff/auth';

export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    verificationCodeRequestSchema,
    'INVALID_VERIFY_EMAIL_CODE_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const { response, json, failureKind } = await forwardAuthRequest(
    'POST',
    '/auth/verify-email-code',
    parsed.data,
    { headers: getForwardHeaders(request) },
    { requestHeaders: request.headers, responseSchema: verifySignupCodeTransportResponseSchema },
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
    typeof json.signupGrant === 'string' &&
    typeof json.grantExpiresInSeconds === 'number'
  ) {
    setVerificationGrantCookie(
      nextResponse,
      'signup',
      json.signupGrant,
      json.grantExpiresInSeconds,
    );
  }

  return nextResponse;
}
