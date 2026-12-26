import type { AuthLoginThrottleScope } from '../auth-login-metrics.service.js';

export const AUTH_LOGIN_BURST_THROTTLER = 'login-burst';
export const AUTH_LOGIN_SUSTAINED_THROTTLER = 'login-sustained';

/** The name `@nestjs/throttler` gives the unnamed throttler: the limit of one route (AU-R165). */
export const ROUTE_THROTTLER = 'default';
export const SESSION_ADDRESS_THROTTLER = 'session-address';
export const SESSION_ADDRESS_WINDOW_MS = 60_000;
/**
 * One address may send this many times the route limit with a session before the session is confirmed, over all routes
 * together. It bounds the database reads of unknown sessions; the limit members meet is their account's.
 */
export const SESSION_ADDRESS_LIMIT_MULTIPLIER = 50;

export function resolveAuthLoginThrottleScope(
  throttlerName: string | undefined,
): AuthLoginThrottleScope | null {
  if (throttlerName === AUTH_LOGIN_BURST_THROTTLER) {
    return 'ip_burst';
  }
  if (throttlerName === AUTH_LOGIN_SUSTAINED_THROTTLER) {
    return 'ip_sustained';
  }
  return null;
}
