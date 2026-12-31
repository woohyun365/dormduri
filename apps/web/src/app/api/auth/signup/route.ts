import type { NextRequest } from 'next/server';
import {
  AUTH_VERIFICATION_GRANT_HEADER,
  signupRequestSchema,
  signupResponseSchema,
} from '@repo/account-contract';
import { SIGNUP_SOURCE_HEADER, formatSignupSource } from '@repo/product-metrics-contract';
import {
  buildJsonResponse,
  clearVerificationGrantCookie,
  forwardAuthRequest,
  getForwardHeaders,
  getVerificationGrantCookie,
  parseStrictJsonRequest,
  setAuthTransportCookies,
} from '@/app/api/_bff/auth';
import { clearEntryCookie, readEntryCookie } from '@/app/api/_bff/entry/entry-cookie';

const signupUpstreamResponseSchema = signupResponseSchema.superRefine((value, context) => {
  if (value.success !== true) {
    return;
  }
  for (const field of ['accessToken', 'renewalToken'] as const) {
    if (typeof value[field] !== 'string') {
      context.addIssue({
        code: 'custom',
        message: `Successful signup response requires ${field}.`,
        path: [field],
      });
    }
  }
  if (value.rememberMe !== false) {
    context.addIssue({
      code: 'custom',
      message: 'Signup session must use browser-session persistence.',
      path: ['rememberMe'],
    });
  }
});

export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(
    request,
    signupRequestSchema,
    'INVALID_SIGNUP_REQUEST',
  );
  if (!parsed.success) {
    return parsed.response;
  }

  const entry = readEntryCookie(request);
  const { response, json, failureKind } = await forwardAuthRequest(
    'POST',
    '/auth/signup',
    parsed.data,
    {
      headers: getForwardHeaders(request, {
        [AUTH_VERIFICATION_GRANT_HEADER]:
          getVerificationGrantCookie(request, 'signup') ?? undefined,
        // Where the visitor came from. Without it the signup is the same, and is counted as one from an unknown place.
        [SIGNUP_SOURCE_HEADER]: entry ? formatSignupSource(entry.source) : undefined,
      }),
    },
    {
      requestHeaders: request.headers,
      responseSchema: signupUpstreamResponseSchema,
    },
  );

  if (failureKind) {
    return buildJsonResponse(response, {
      success: false,
      code: 'AUTH_SERVICE_UNAVAILABLE',
      userActionable: true,
    });
  }

  const nextResponse = buildJsonResponse(response, {
    success: json.success,
    error: json.error,
    code: json.code,
    userActionable: json.userActionable,
    retryAfterSeconds: json.retryAfterSeconds,
    fieldErrors: json.fieldErrors,
    user: json.user,
  });

  if (
    json.success === true &&
    typeof json.accessToken === 'string' &&
    typeof json.renewalToken === 'string' &&
    json.rememberMe === false
  ) {
    setAuthTransportCookies(nextResponse, {
      accessToken: json.accessToken,
      renewalToken: json.renewalToken,
      rememberMe: false,
      login: { request, restricted: false },
    });
    clearVerificationGrantCookie(nextResponse, 'signup');
    clearEntryCookie(nextResponse);
  } else if (
    // The proof of the address has no use left: the service did not take it, the address has an account, or the
    // beta allowlist does not take the address (the screen asks for a new code from the first step).
    json.code === 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED' ||
    json.code === 'AUTH_EMAIL_ALREADY_REGISTERED' ||
    json.code === 'AUTH_SIGNUP_NOT_INVITED'
  ) {
    clearVerificationGrantCookie(nextResponse, 'signup');
  }

  return nextResponse;
}
