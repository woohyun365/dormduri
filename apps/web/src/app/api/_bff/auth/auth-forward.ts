import type { NextRequest } from 'next/server';
import {
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  genericErrorResponseSchema,
} from '@repo/account-contract';
import { sendBffUpstreamRequest } from '@/app/api/_bff/forward';
import {
  startBffReliabilityMeasurement,
  type BffReliabilityOutcome,
} from '@/app/api/_bff/reliability';
import {
  buildUpstreamForwardHeaders,
  filterForwardHeaderRecord,
  readBffJsonResponse,
} from '@/app/api/_bff/security';
import { pickAuthMutationResponseBody } from './auth-request-guard';

const ALLOWED_AUTH_METHODS = new Set(['GET', 'POST', 'DELETE']);

// Refusals the API answers before or beside the endpoint's own answer: 401 when the session is gone, 403 for the reconsent
// gate or a missing capability, and 429 when a request limit is spent, the IP limit of the throttler guard on every route
// as well as the endpoint's own limits. The answer's contract does not list them all (the IP limit's TOO_MANY_REQUESTS is
// in none of the enumerated failure codes), so they reach the screen as the refusal they are.
const PASSED_REFUSAL_STATUSES = new Set([401, 403, 429]);

// The API error filter (apps/api/src/platform/http/api-exception.filter.ts) adds these to every refusal body. They are
// the filter's envelope, not the endpoint's answer, so any other refusal is checked against the answer's contract without
// them: one whose code the contract knows then reaches the screen instead of turning into a 502.
const API_ERROR_ENVELOPE_FIELDS = ['statusCode', 'timestamp', 'path'] as const;

function withoutApiErrorEnvelope(json: Record<string, unknown>): Record<string, unknown> {
  const answer = { ...json };
  for (const field of API_ERROR_ENVELOPE_FIELDS) delete answer[field];
  return answer;
}

export type AuthUpstreamResponseSchema = {
  safeParse(
    value: unknown,
  ): { success: true; data: Record<string, unknown> } | { success: false; error: unknown };
};

export type AuthForwardFailureKind =
  'timeout' | 'aborted' | 'network' | 'upstream' | 'invalid-response';

export type AuthForwardOptions = {
  requestHeaders?: Pick<Headers, 'get'>;
  timeoutMs?: number;
  responseSchema?: AuthUpstreamResponseSchema;
  operation?: string;
};

export type AuthForwardResult = {
  response: Response;
  json: Record<string, unknown>;
  failureKind?: AuthForwardFailureKind;
};

function normalizeHeaders(initHeaders?: HeadersInit): Record<string, string | undefined> {
  if (!initHeaders) {
    return {};
  }

  if (initHeaders instanceof Headers) {
    const headers: Record<string, string> = {};
    initHeaders.forEach((value, key) => {
      headers[key] = value;
    });
    return headers;
  }

  if (Array.isArray(initHeaders)) {
    return Object.fromEntries(initHeaders);
  }

  return initHeaders;
}

function buildSafeAuthForwardResult(
  code: string,
  status = 502,
  failureKind?: AuthForwardFailureKind,
): {
  response: Response;
  json: Record<string, unknown>;
  failureKind?: AuthForwardFailureKind;
} {
  return {
    response: new Response(JSON.stringify({ success: false, code }), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    }),
    json: { success: false, code },
    ...(failureKind ? { failureKind } : {}),
  };
}

function classifySafeJsonFailure(
  json: Record<string, unknown>,
): AuthForwardFailureKind | undefined {
  const code = json.code;
  if (
    code === 'BFF_UPSTREAM_MALFORMED_JSON_RESPONSE' ||
    code === 'BFF_UPSTREAM_NON_JSON_RESPONSE'
  ) {
    return 'invalid-response';
  }
  return undefined;
}

const AUTH_OPERATION_BY_PATH: Readonly<Record<string, string>> = {
  '/auth/login': 'auth.login',
  '/auth/logout': 'auth.session.logout',
  '/auth/session': 'auth.session.read',
  '/auth/sessions': 'auth.session.list',
  '/auth/sessions/revoke-others': 'auth.session.revoke_others',
  '/auth/renew-session': 'auth.session.renew',
  '/auth/signup': 'auth.signup.create',
  '/auth/signup/validate-nickname': 'auth.signup.validate_nickname',
  '/auth/send-signup-code': 'auth.signup.send_code',
  '/auth/verify-email-code': 'auth.signup.verify_code',
  '/auth/send-reset-code': 'auth.password_reset.send_code',
  '/auth/verify-reset-code': 'auth.password_reset.verify_code',
  '/auth/reset-password': 'auth.password_reset.complete',
  '/auth/change-password': 'auth.change_password',
  '/auth/send-change-password-code': 'auth.change_password.send_code',
  '/auth/verify-change-password-code': 'auth.change_password.verify_code',
  '/auth/change-password/email-code': 'auth.change_password.email_code',
  '/auth/recovery-email': 'auth.recovery_email',
  '/auth/recovery-email/code': 'auth.recovery_email.send_code',
  '/auth/find-email/code': 'auth.find_email.send_code',
  '/auth/find-email/verify': 'auth.find_email.verify_code',
  '/auth/dev/users': 'auth.dev_users',
};

function resolveAuthOperation(path: string, explicitOperation: string | undefined): string {
  return explicitOperation ?? AUTH_OPERATION_BY_PATH[path] ?? 'auth.request';
}

async function readPasswordHashCapacityResponse(
  response: Response,
): Promise<AuthForwardResult | null> {
  if (response.status !== 503) {
    return null;
  }

  const safeResult = await readBffJsonResponse(response, { redactSensitiveFields: true });
  const retryAfterSeconds = Number(safeResult.json.retryAfterSeconds);
  if (
    safeResult.json.success !== false ||
    safeResult.json.code !== AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds <= 0
  ) {
    return null;
  }

  return {
    response: safeResult.response,
    json: {
      success: false,
      code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
      userActionable: false,
      retryAfterSeconds: Math.ceil(retryAfterSeconds),
    },
  };
}

export async function forwardAuthRequest(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: Record<string, unknown>,
  init?: { headers?: HeadersInit; signal?: AbortSignal | null },
  options: AuthForwardOptions = {},
): Promise<AuthForwardResult> {
  const normalizedInitHeaders = normalizeHeaders(init?.headers);
  const operation = resolveAuthOperation(path, options.operation);
  const measurement = startBffReliabilityMeasurement({
    operation,
    method,
    authenticated: typeof normalizedInitHeaders.Authorization === 'string',
    userAgent: normalizedInitHeaders['user-agent'],
  });
  const complete = (
    result: AuthForwardResult,
    explicitOutcome?: BffReliabilityOutcome,
  ): AuthForwardResult => {
    const status = result.response.status;
    const failureOutcome: Partial<Record<AuthForwardFailureKind, BffReliabilityOutcome>> = {
      timeout: 'timeout',
      aborted: 'aborted',
      network: 'network',
      upstream: 'upstream_error',
      'invalid-response': 'invalid_response',
    };
    measurement.complete({
      outcome:
        explicitOutcome ??
        (result.failureKind ? failureOutcome[result.failureKind] : undefined) ??
        (status >= 500 ? 'upstream_error' : status >= 400 ? 'client_error' : 'success'),
      status,
    });
    return result;
  };
  if (!ALLOWED_AUTH_METHODS.has(method)) {
    return complete(buildSafeAuthForwardResult('BFF_METHOD_NOT_ALLOWED', 405), 'client_error');
  }

  const upstream = await sendBffUpstreamRequest({
    operation,
    method,
    path,
    allowedPathPrefix: '/auth',
    headers: buildUpstreamForwardHeaders(
      {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...normalizedInitHeaders,
        ...measurement.correlationHeaders,
      },
      { requestHeaders: options.requestHeaders, allowAuthorization: true },
    ),
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: init?.signal,
    timeoutMs: options.timeoutMs,
  });
  if (!upstream.ok) {
    switch (upstream.failure) {
      case 'invalid-config':
        return complete(buildSafeAuthForwardResult('BFF_UPSTREAM_URL_INVALID'), 'invalid_config');
      case 'timeout':
        return complete(buildSafeAuthForwardResult('BFF_UPSTREAM_TIMEOUT', 504, 'timeout'));
      case 'aborted':
        return complete(buildSafeAuthForwardResult('BFF_UPSTREAM_ABORTED', 503, 'aborted'));
      case 'network':
        return complete(buildSafeAuthForwardResult('BFF_UPSTREAM_NETWORK_ERROR', 503, 'network'));
    }
  }
  const response = upstream.response;

  if (response.status >= 500) {
    const capacityResponse = await readPasswordHashCapacityResponse(response);
    if (capacityResponse) {
      if (!options.responseSchema) {
        return complete(capacityResponse, 'upstream_error');
      }
      const parsed = options.responseSchema.safeParse(capacityResponse.json);
      if (parsed.success) {
        return complete(
          { response: capacityResponse.response, json: parsed.data },
          'upstream_error',
        );
      }
    }
    return complete(buildSafeAuthForwardResult('BFF_UPSTREAM_UNAVAILABLE', 503, 'upstream'));
  }

  const safeResult = await readBffJsonResponse(response);
  const safeJsonFailure = classifySafeJsonFailure(safeResult.json);
  if (safeJsonFailure) {
    return complete({ ...safeResult, failureKind: safeJsonFailure });
  }

  if (
    options.responseSchema &&
    PASSED_REFUSAL_STATUSES.has(safeResult.response.status) &&
    typeof safeResult.json.code === 'string'
  ) {
    // Passed as the refusal it is, before the answer's contract, with only the safe error fields checked against the
    // common error shape: the screen renews the session after a 401, sends a member who owes reconsent to the reconsent
    // screen and waits out a 429 (its wait and Retry-After header go with it). A 401, 403 or 429 without a code did not
    // come from the API and still meets the contract check.
    const refusal: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(pickAuthMutationResponseBody(safeResult.json))) {
      if (value !== undefined) refusal[field] = value;
    }
    const checked = genericErrorResponseSchema.safeParse(refusal);
    if (!checked.success) {
      return complete(
        buildSafeAuthForwardResult('BFF_UPSTREAM_SCHEMA_MISMATCH', 502, 'invalid-response'),
      );
    }
    return complete({ response: safeResult.response, json: checked.data });
  }

  if (options.responseSchema) {
    const parsed = options.responseSchema.safeParse(
      safeResult.response.status >= 400
        ? withoutApiErrorEnvelope(safeResult.json)
        : safeResult.json,
    );
    if (!parsed.success) {
      return complete(
        buildSafeAuthForwardResult('BFF_UPSTREAM_SCHEMA_MISMATCH', 502, 'invalid-response'),
      );
    }
    return complete({ response: safeResult.response, json: parsed.data });
  }

  return complete(safeResult);
}

export function getForwardHeaders(
  request: NextRequest,
  extraHeaders?: Record<string, string | undefined>,
) {
  return filterForwardHeaderRecord(
    {
      'user-agent': request.headers.get('user-agent') ?? undefined,
      ...(extraHeaders ?? {}),
    },
    { allowAuthorization: true },
  );
}
