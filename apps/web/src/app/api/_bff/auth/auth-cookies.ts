import { AUTH_KEPT_SESSION_DAYS } from '@repo/account-contract';
import type { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
  resolveAuthCookieNames,
  resolveRestrictedMarkCookieName,
} from '@/config/auth-cookie.config';
import { normalizeWebRuntimeMode, type WebRuntimeMode } from '@/config/env';
import { withBffSpan } from '@/observability/sentry/bff-span';

export {
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
};
export const REMEMBER_ME_RENEWAL_TTL_SECONDS = 60 * 60 * 24 * AUTH_KEPT_SESSION_DAYS;

export function getAuthCookieNames(runtimeMode?: WebRuntimeMode) {
  return resolveAuthCookieNames(runtimeMode);
}

export function getAuthTokenCookie(request: NextRequest) {
  return request.cookies.get(getAuthCookieNames().access)?.value;
}

export function getAuthRenewalTokenCookie(request: NextRequest) {
  return request.cookies.get(getAuthCookieNames().renewal)?.value;
}

export function setAuthCookie(
  response: NextResponse,
  token: string,
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  const cookieNames = getAuthCookieNames(runtimeMode);
  const cookieOptions = {
    name: cookieNames.access,
    value: token,
    httpOnly: true,
    secure: runtimeMode === 'production',
    sameSite: 'lax',
    path: '/',
  } as const;

  response.cookies.set(cookieOptions);
}

export function setAuthRenewalCookie(
  response: NextResponse,
  renewalToken: string,
  rememberMe: boolean,
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  const cookieNames = getAuthCookieNames(runtimeMode);
  const cookieOptions = {
    name: cookieNames.renewal,
    value: renewalToken,
    httpOnly: true,
    secure: runtimeMode === 'production',
    sameSite: 'lax',
    path: '/',
  } as const;

  if (rememberMe) {
    response.cookies.set({
      ...cookieOptions,
      maxAge: REMEMBER_ME_RENEWAL_TTL_SECONDS,
    });
    return;
  }

  response.cookies.set(cookieOptions);
}

/**
 * Leaves the mark of a suspended or banned member's login, or takes it away with `null` (AU-R164). It says only that the
 * last answer was a restriction, never which one, and lives as long as the login's renewal cookie: a login that ends with
 * the browser takes its mark along.
 */
export function setRestrictedMark(
  response: NextResponse,
  login: { rememberMe: boolean } | null,
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  response.cookies.set({
    name: resolveRestrictedMarkCookieName(runtimeMode),
    value: login ? '1' : '',
    httpOnly: true,
    secure: runtimeMode === 'production',
    sameSite: 'lax',
    path: '/',
    ...(login
      ? login.rememberMe
        ? { maxAge: REMEMBER_ME_RENEWAL_TTL_SECONDS }
        : {}
      : { maxAge: 0 }),
  });
}

export function hasRestrictedMark(request: NextRequest): boolean {
  return request.cookies.has(resolveRestrictedMarkCookieName());
}

export function setAuthTransportCookies(
  response: NextResponse,
  input: {
    accessToken: string;
    rememberMe: boolean;
    renewalToken?: string;
    /** Whether the answer of a login said the account is restricted; without it, the mark the request has goes. */
    login?: { request: NextRequest; restricted: boolean };
  },
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  withBffSpan({ name: 'bff.session_cookie', operation: 'auth.cookie.set' }, () => {
    const cookieNames = getAuthCookieNames(runtimeMode);
    setAuthCookie(response, input.accessToken, runtimeMode);
    if (input.login && (input.login.restricted || hasRestrictedMark(input.login.request))) {
      setRestrictedMark(
        response,
        input.login.restricted ? { rememberMe: input.rememberMe } : null,
        runtimeMode,
      );
    }

    if (input.renewalToken) {
      setAuthRenewalCookie(response, input.renewalToken, input.rememberMe, runtimeMode);
      return;
    }

    response.cookies.set({
      name: cookieNames.renewal,
      value: '',
      httpOnly: true,
      secure: runtimeMode === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
  });
}

export function clearAuthCookie(
  response: NextResponse,
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  withBffSpan({ name: 'bff.session_cookie', operation: 'auth.cookie.clear' }, () => {
    const cookieNames = getAuthCookieNames(runtimeMode);
    response.cookies.set({
      name: cookieNames.access,
      value: '',
      httpOnly: true,
      secure: runtimeMode === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    response.cookies.set({
      name: cookieNames.renewal,
      value: '',
      httpOnly: true,
      secure: runtimeMode === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    setRestrictedMark(response, null, runtimeMode);
  });
}
