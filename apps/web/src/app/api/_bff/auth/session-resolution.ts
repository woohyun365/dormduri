import type { NextRequest, NextResponse } from 'next/server';
import {
  apiSessionResponseSchema,
  browserSessionResolutionSchema,
  type ApiSessionRejectionReason,
  type ApiSessionResponse,
  type BrowserSessionResolution,
  renewSessionResponseSchema,
  type RenewSessionResponse,
} from '@repo/account-contract';
import { AUTH_SESSION_STALE_RETRY_HEADER } from '@/auth/model/session-resolution.constants';
import {
  clearAuthCookie,
  getAuthRenewalTokenCookie,
  getAuthTokenCookie,
  hasRestrictedMark,
  setAuthTransportCookies,
  setRestrictedMark,
} from './auth-cookies';
import { BFF_DEFAULT_TIMEOUT_MS } from '../forward';
import { forwardAuthRequest, getForwardHeaders, type AuthForwardResult } from './auth-forward';
import { buildJsonResponse } from './auth-response';

const AUTHORITATIVE_SESSION_REASONS = new Set<ApiSessionRejectionReason>([
  'SESSION_REVOKED',
  'SESSION_EXPIRED',
  'ACCOUNT_DELETED',
  'ACCOUNT_IDENTITY_INCOMPLETE',
]);

function buildSessionResolutionResponse(
  resolution: BrowserSessionResolution,
  status = 200,
): NextResponse {
  return buildJsonResponse(
    new Response('{}', {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
    browserSessionResolutionSchema.parse(resolution),
  );
}

// The browser result carries the session response's reconsent mark only while the member owes reconsent, and its
// restriction only while the account is suspended or banned.
function toAuthenticatedResolution(
  session: Extract<ApiSessionResponse, { authenticated: true }>,
): BrowserSessionResolution {
  return {
    status: 'authenticated',
    user: session.user,
    ...(session.reconsentRequired === true ? { reconsentRequired: true as const } : {}),
    ...(session.restriction ? { restriction: session.restriction } : {}),
  };
}

// `renewed` is the login a renewal answered about. Without one nothing here says how long the login lasts: a mark already
// there keeps its end, and a new one ends with the browser.
function buildAuthenticatedResponse(
  request: NextRequest,
  session: Extract<ApiSessionResponse, { authenticated: true }>,
  renewed?: { rememberMe: boolean },
): NextResponse {
  const response = buildSessionResolutionResponse(toAuthenticatedResolution(session));
  const marked = hasRestrictedMark(request);
  if (!session.restriction) {
    if (marked) setRestrictedMark(response, null);
  } else if (renewed || !marked) {
    setRestrictedMark(response, renewed ?? { rememberMe: false });
  }
  return response;
}

function buildUnavailableResponse(result?: AuthForwardResult): NextResponse {
  const status = result && result.response.status >= 500 ? result.response.status : 503;
  const response = buildSessionResolutionResponse(
    { status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' },
    status,
  );
  // Only the service's own limit carries a time here, so the browser asks again no sooner (auth/api/client.ts).
  const limit = result?.response.status === 429 && result.response.headers.get('Retry-After');
  if (limit) response.headers.set('Retry-After', limit);
  return response;
}

function buildUnauthenticatedResponse(clearCookies = true): NextResponse {
  const response = buildSessionResolutionResponse({ status: 'unauthenticated' });
  if (clearCookies) {
    clearAuthCookie(response);
  }
  return response;
}

function buildStaleRetryResponse(retryAfterMilliseconds: number): NextResponse {
  const response = buildUnavailableResponse();
  response.headers.set(AUTH_SESSION_STALE_RETRY_HEADER, String(retryAfterMilliseconds));
  return response;
}

// One check may ask the service three times. All of them share the time one call has, so the browser, which waits a little
// longer (BROWSER_CALL_LIMIT_MS), hears this answer with the cookies it carries.
function startClock(): () => number {
  const end = Date.now() + BFF_DEFAULT_TIMEOUT_MS;
  return () => Math.max(1, end - Date.now());
}

async function fetchApiSession(
  request: NextRequest,
  accessToken: string,
  timeLeft: () => number,
): Promise<
  | { success: true; result: AuthForwardResult; session: ApiSessionResponse }
  | { success: false; result: AuthForwardResult }
> {
  const result = await forwardAuthRequest(
    'GET',
    '/auth/session',
    undefined,
    {
      headers: getForwardHeaders(request, { Authorization: `Bearer ${accessToken}` }),
      signal: request.signal,
    },
    {
      requestHeaders: request.headers,
      responseSchema: apiSessionResponseSchema,
      timeoutMs: timeLeft(),
    },
  );
  const parsed = apiSessionResponseSchema.safeParse(result.json);
  if (result.failureKind || !parsed.success || !result.response.ok) {
    return { success: false, result };
  }
  return { success: true, result, session: parsed.data };
}

async function renewApiSession(
  request: NextRequest,
  renewalToken: string,
  timeLeft: () => number,
): Promise<
  | { success: true; result: AuthForwardResult; renewal: RenewSessionResponse }
  | { success: false; result: AuthForwardResult }
> {
  const result = await forwardAuthRequest(
    'POST',
    '/auth/renew-session',
    { renewalToken },
    {
      headers: getForwardHeaders(request),
      signal: request.signal,
    },
    {
      requestHeaders: request.headers,
      responseSchema: renewSessionResponseSchema,
      timeoutMs: timeLeft(),
    },
  );
  const parsed = renewSessionResponseSchema.safeParse(result.json);
  if (result.failureKind || !parsed.success || !result.response.ok) {
    return { success: false, result };
  }
  return { success: true, result, renewal: parsed.data };
}

function setRenewedCookies(
  response: NextResponse,
  renewal: {
    accessToken: string;
    renewalToken: string;
    rememberMe: boolean;
  },
) {
  setAuthTransportCookies(response, {
    accessToken: renewal.accessToken,
    renewalToken: renewal.renewalToken,
    rememberMe: renewal.rememberMe,
  });
}

export async function resolveBrowserSession(request: NextRequest): Promise<NextResponse> {
  const accessToken = getAuthTokenCookie(request);
  const renewalToken = getAuthRenewalTokenCookie(request);
  const timeLeft = startClock();

  // There is no login cookie to clear, so the answer clears none and undoes no login made elsewhere. A mark left by a
  // login that ran out goes.
  if (!accessToken && !renewalToken) {
    const response = buildUnauthenticatedResponse(false);
    if (hasRestrictedMark(request)) setRestrictedMark(response, null);
    return response;
  }

  if (accessToken) {
    const accessResolution = await fetchApiSession(request, accessToken, timeLeft);
    if (!accessResolution.success) {
      return buildUnavailableResponse(accessResolution.result);
    }
    if (accessResolution.session.authenticated) {
      return buildAuthenticatedResponse(request, accessResolution.session);
    }
    if (AUTHORITATIVE_SESSION_REASONS.has(accessResolution.session.reason)) {
      return buildUnauthenticatedResponse();
    }
  }

  if (!renewalToken) {
    return buildUnauthenticatedResponse();
  }

  const renewalResolution = await renewApiSession(request, renewalToken, timeLeft);
  if (!renewalResolution.success) {
    return buildUnavailableResponse(renewalResolution.result);
  }
  if (!renewalResolution.renewal.success) {
    if (renewalResolution.renewal.code === 'AUTH_SESSION_RENEWAL_STALE') {
      return buildStaleRetryResponse(renewalResolution.renewal.retryAfterMilliseconds);
    }
    return buildUnauthenticatedResponse();
  }

  const renewal = renewalResolution.renewal;
  if (
    typeof renewal.accessToken !== 'string' ||
    typeof renewal.renewalToken !== 'string' ||
    typeof renewal.rememberMe !== 'boolean'
  ) {
    return buildUnavailableResponse();
  }

  const renewedAccessResolution = await fetchApiSession(request, renewal.accessToken, timeLeft);
  if (!renewedAccessResolution.success) {
    const response = buildUnavailableResponse(renewedAccessResolution.result);
    setRenewedCookies(response, {
      accessToken: renewal.accessToken,
      renewalToken: renewal.renewalToken,
      rememberMe: renewal.rememberMe,
    });
    return response;
  }
  if (!renewedAccessResolution.session.authenticated) {
    return buildUnauthenticatedResponse();
  }

  const response = buildAuthenticatedResponse(request, renewedAccessResolution.session, {
    rememberMe: renewal.rememberMe,
  });
  setRenewedCookies(response, {
    accessToken: renewal.accessToken,
    renewalToken: renewal.renewalToken,
    rememberMe: renewal.rememberMe,
  });
  return response;
}
