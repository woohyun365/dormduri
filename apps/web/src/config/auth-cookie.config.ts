import { normalizeWebRuntimeMode, type WebRuntimeMode } from './env';

export const AUTH_COOKIE_NAME = 'auth-token';
export const AUTH_RENEWAL_COOKIE_NAME = 'auth-renewal-token';
export const PRODUCTION_AUTH_COOKIE_NAME = '__Host-auth-token';
export const PRODUCTION_AUTH_RENEWAL_COOKIE_NAME = '__Host-auth-renewal-token';
export const RESTRICTED_MARK_COOKIE_NAME = 'auth-restricted';
export const PRODUCTION_RESTRICTED_MARK_COOKIE_NAME = '__Host-auth-restricted';

export function resolveAuthCookieNames(
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  if (runtimeMode === 'production') {
    return {
      access: PRODUCTION_AUTH_COOKIE_NAME,
      renewal: PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
    } as const;
  }

  return {
    access: AUTH_COOKIE_NAME,
    renewal: AUTH_RENEWAL_COOKIE_NAME,
  } as const;
}

/**
 * The mark of a suspended or banned member's login (docs/policies/authentication.md AU-R164). It is no credential: it
 * only picks the frame of a page's first draw, so it stays out of `resolveAuthCookieNames`, the names that say a login
 * may be there.
 */
export function resolveRestrictedMarkCookieName(
  runtimeMode: WebRuntimeMode = normalizeWebRuntimeMode(process.env.NODE_ENV),
) {
  return runtimeMode === 'production'
    ? PRODUCTION_RESTRICTED_MARK_COOKIE_NAME
    : RESTRICTED_MARK_COOKIE_NAME;
}
