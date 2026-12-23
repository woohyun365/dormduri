import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { resolveAuthCookieNames } from '@/config/auth-cookie.config';
import { getWebEnv } from '@/config/env';
import { withBffSpan } from '@/observability/sentry/bff-span';
import { refuseForeignOrigin } from './request-origin';
import {
  buildBffUpstreamUrl,
  buildSafeBffErrorResponse,
  buildUpstreamForwardHeaders,
  readBffJsonResponse,
} from './security';
import {
  normalizeBffOperation,
  startBffReliabilityMeasurement,
  type BffReliabilityOutcome,
} from './reliability';

const ALLOWED_BFF_METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);
const ALLOWED_BODY_MODES = new Set(['none', 'json']);
export const BFF_DEFAULT_TIMEOUT_MS = 8_000;

type BffMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type BodyMode = 'none' | 'json';

export type BffUpstreamFailure = 'invalid-config' | 'timeout' | 'aborted' | 'network';

type SafeParseSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

export type BffRouteContext<TParams extends Record<string, string>> = {
  params: Promise<TParams>;
};

export async function resolveBffRouteParams<TParams extends Record<string, string>>(
  context: BffRouteContext<TParams>,
): Promise<TParams> {
  return context.params;
}

export function encodeBffPathSegment(input: string): string {
  return encodeURIComponent(input);
}

export function getBffAuthTokenCookie(request: NextRequest): string | undefined {
  return request.cookies.get(resolveAuthCookieNames().access)?.value;
}

export function getBffForwardHeaders(
  request: NextRequest,
  options: {
    authenticated?: boolean;
    contentType?: string;
    correlationHeaders?: Record<string, string>;
  } = {},
): Record<string, string> {
  const headers = buildUpstreamForwardHeaders(
    {
      'user-agent': request.headers.get('user-agent') ?? undefined,
      ...(options.correlationHeaders ?? {}),
      ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
    },
    { requestHeaders: request.headers },
  );

  if (options.authenticated === true) {
    const token = getBffAuthTokenCookie(request);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  return headers;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

type BffUpstreamRequest = {
  method: string;
  path: string;
  allowedPathPrefix: '/api' | '/auth';
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal | null;
  timeoutMs?: number;
};
type BffUpstreamResult =
  { ok: true; response: Response } | { ok: false; failure: BffUpstreamFailure };

const UPSTREAM_FAILURE_OUTCOME = {
  'invalid-config': 'invalid_config',
  timeout: 'timeout',
  aborted: 'aborted',
  network: 'network',
} as const satisfies Record<BffUpstreamFailure, BffReliabilityOutcome>;

// The one upstream call every BFF forward makes: a path under the allowed prefix of the configured API, no-store,
// bounded by the timeout and by the caller's abort. Each caller turns a failure into its own safe response.
export async function sendBffUpstreamRequest(
  input: BffUpstreamRequest & { operation: string | undefined },
): Promise<BffUpstreamResult> {
  return withBffSpan(
    { name: 'bff.upstream', operation: normalizeBffOperation(input.operation) },
    () => callBffUpstream(input),
    (result) =>
      result.ok
        ? { status: result.response.status }
        : { outcome: UPSTREAM_FAILURE_OUTCOME[result.failure] },
  );
}

async function callBffUpstream(input: BffUpstreamRequest): Promise<BffUpstreamResult> {
  let upstreamUrl: string;
  try {
    upstreamUrl = buildBffUpstreamUrl({
      apiUpstreamUrl: getWebEnv().apiUpstreamUrl,
      path: input.path,
      allowedPathPrefix: input.allowedPathPrefix,
    });
  } catch {
    return { ok: false, failure: 'invalid-config' };
  }

  const abortController = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    abortController.abort();
  }, input.timeoutMs ?? BFF_DEFAULT_TIMEOUT_MS);
  const callerSignal = input.signal ?? undefined;
  const abortFromCaller = () => abortController.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    const response = await fetch(upstreamUrl, {
      method: input.method,
      headers: input.headers,
      ...(input.body === undefined ? {} : { body: input.body }),
      cache: 'no-store',
      signal: abortController.signal,
    });
    return { ok: true, response };
  } catch (error) {
    if (timedOut) return { ok: false, failure: 'timeout' };
    if (callerSignal?.aborted || isAbortError(error)) return { ok: false, failure: 'aborted' };
    return { ok: false, failure: 'network' };
  } finally {
    clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

function appendRequestSearch(path: string, request: NextRequest): string {
  const search = request.nextUrl.search;
  if (!search) {
    return path;
  }
  return `${path}${search}`;
}

async function readJsonBody(request: NextRequest): Promise<string | undefined> {
  const text = await request.text();
  if (text.trim().length === 0) {
    return undefined;
  }
  return text;
}

function validateForwardInput(input: {
  method: string;
  bodyMode?: string;
}): NextResponse | undefined {
  const bodyMode = input.bodyMode ?? 'none';
  if (!ALLOWED_BFF_METHODS.has(input.method)) {
    return buildSafeBffErrorResponse('BFF_METHOD_NOT_ALLOWED', 405);
  }

  if (!ALLOWED_BODY_MODES.has(bodyMode)) {
    return buildSafeBffErrorResponse('BFF_BODY_MODE_INVALID', 400);
  }

  return undefined;
}

export async function forwardBffRequest<TResponse = unknown>(input: {
  request: NextRequest;
  method: BffMethod;
  path: string;
  operation?: string;
  authenticated?: boolean;
  includeQuery?: boolean;
  bodyMode?: BodyMode;
  body?: string;
  timeoutMs?: number;
  responseSchema?: SafeParseSchema<TResponse>;
}): Promise<NextResponse> {
  const measurement = startBffReliabilityMeasurement({
    operation: input.operation,
    method: input.method,
    authenticated: input.authenticated === true,
    request: input.request,
  });
  const complete = (response: NextResponse, outcome?: BffReliabilityOutcome) => {
    measurement.complete({
      outcome:
        outcome ??
        (response.status >= 500
          ? 'upstream_error'
          : response.status >= 400
            ? 'client_error'
            : 'success'),
      status: response.status,
    });
    return response;
  };
  const invalidInputResponse = validateForwardInput(input);
  if (invalidInputResponse) {
    return complete(invalidInputResponse, 'client_error');
  }
  // The member's cookie rides along, so a write another site asked for stops before it reaches the API.
  const refusal = input.method === 'GET' ? undefined : refuseForeignOrigin(input.request);
  if (refusal) return complete(refusal, 'client_error');

  const body =
    input.bodyMode === 'json' ? (input.body ?? (await readJsonBody(input.request))) : undefined;
  // A body the route wrote is JSON whatever the browser sent it as: a beacon sends text/plain, which the API does not
  // parse.
  const contentType = body
    ? input.body === undefined
      ? (input.request.headers.get('content-type') ?? 'application/json')
      : 'application/json'
    : undefined;
  const upstreamPath =
    input.includeQuery === true ? appendRequestSearch(input.path, input.request) : input.path;

  const upstream = await sendBffUpstreamRequest({
    operation: input.operation,
    method: input.method,
    path: upstreamPath,
    allowedPathPrefix: '/api',
    headers: getBffForwardHeaders(input.request, {
      authenticated: input.authenticated,
      contentType,
      correlationHeaders: measurement.correlationHeaders,
    }),
    ...(body ? { body } : {}),
    signal: input.request.signal,
    timeoutMs: input.timeoutMs,
  });
  if (!upstream.ok) {
    switch (upstream.failure) {
      case 'invalid-config':
        return complete(buildSafeBffErrorResponse('BFF_UPSTREAM_URL_INVALID'), 'invalid_config');
      case 'timeout':
        return complete(buildSafeBffErrorResponse('BFF_UPSTREAM_TIMEOUT', 504), 'timeout');
      case 'aborted':
        return complete(buildSafeBffErrorResponse('BFF_UPSTREAM_ABORTED', 503), 'aborted');
      case 'network':
        return complete(buildSafeBffErrorResponse('BFF_UPSTREAM_UNAVAILABLE'), 'network');
    }
  }
  const response = upstream.response;

  if (response.status === 204 || response.status === 304) {
    return complete(new NextResponse(null, { status: response.status }));
  }

  const { response: safeResponse, json } = await readBffJsonResponse(response, {
    redactSensitiveFields: true,
  });
  const invalidResponse =
    json.code === 'BFF_UPSTREAM_NON_JSON_RESPONSE' ||
    json.code === 'BFF_UPSTREAM_MALFORMED_JSON_RESPONSE';
  if (safeResponse.ok && input.responseSchema) {
    const parsed = input.responseSchema.safeParse(json);
    if (!parsed.success) {
      return complete(buildSafeBffErrorResponse('BFF_UPSTREAM_SCHEMA_INVALID'), 'invalid_response');
    }
    return complete(NextResponse.json(parsed.data, { status: safeResponse.status }));
  }
  const nextResponse = NextResponse.json(json, { status: safeResponse.status });
  return complete(nextResponse, invalidResponse ? 'invalid_response' : undefined);
}

export async function forwardValidatedBffRequest<T>(
  input: Parameters<typeof forwardBffRequest>[0] & {
    responseSchema: SafeParseSchema<T>;
  },
): Promise<NextResponse> {
  const { responseSchema, ...forwardInput } = input;
  return forwardBffRequest({ ...forwardInput, responseSchema });
}
