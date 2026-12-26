import type { NextRequest } from 'next/server';
import {
  AUTH_ACCOUNT_RESTRICTED_CODE,
  loginRequestSchema,
  loginResponseSchema,
} from '@repo/account-contract';
import {
  buildJsonResponse,
  forwardAuthRequest,
  getForwardHeaders,
  parseStrictJsonRequest,
  setAuthTransportCookies,
} from '@/app/api/_bff/auth';

const loginUpstreamResponseSchema = loginResponseSchema.superRefine((value, context) => {
  if (value.success !== true) {
    return;
  }
  for (const field of ['accessToken', 'renewalToken'] as const) {
    if (typeof value[field] !== 'string') {
      context.addIssue({
        code: 'custom',
        message: `Successful login response requires ${field}.`,
        path: [field],
      });
    }
  }
  if (typeof value.rememberMe !== 'boolean') {
    context.addIssue({
      code: 'custom',
      message: 'Successful login response requires rememberMe.',
      path: ['rememberMe'],
    });
  }
});

export async function POST(request: NextRequest) {
  const parsed = await parseStrictJsonRequest(request, loginRequestSchema, 'INVALID_LOGIN_REQUEST');
  if (!parsed.success) {
    return parsed.response;
  }

  const { response, json, failureKind } = await forwardAuthRequest(
    'POST',
    '/auth/login',
    parsed.data,
    {
      headers: getForwardHeaders(request),
    },
    {
      requestHeaders: request.headers,
      responseSchema: loginUpstreamResponseSchema,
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
    fieldErrors: json.fieldErrors,
    locked: json.locked,
    remainingSeconds: json.remainingSeconds,
    retryAfterSeconds: json.retryAfterSeconds,
    // The reconsent mark reaches the browser only on a successful login that owes reconsent (absent otherwise).
    ...(json.success === true && json.reconsentRequired === true
      ? { reconsentRequired: true }
      : {}),
    // The restriction of a suspended or banned account goes with a login that made a restricted session (AU-R164), or
    // with its own code when the API made none.
    ...((json.success === true || json.code === AUTH_ACCOUNT_RESTRICTED_CODE) &&
    json.restriction !== undefined
      ? { restriction: json.restriction }
      : {}),
  });

  if (
    json.success === true &&
    typeof json.accessToken === 'string' &&
    typeof json.renewalToken === 'string' &&
    typeof json.rememberMe === 'boolean'
  ) {
    setAuthTransportCookies(nextResponse, {
      accessToken: json.accessToken,
      rememberMe: json.rememberMe,
      renewalToken: json.renewalToken,
      login: { request, restricted: json.restriction !== undefined },
    });
  }

  return nextResponse;
}
