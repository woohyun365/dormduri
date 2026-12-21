import { AUTH_ARRIVAL_PATH } from './arrival';

// The screens a `next` may name after login: the protected screens a signed-out member is sent to login from
// (src/proxy.ts, whose test keeps the two lists equal). Anything else lands on the arrival screen: another site,
// an API or auth path, an empty or dot segment, an encoded character, a query, a backslash.
export const LOGIN_RETURN_PATH_ROOTS = [
  '/account',
  '/main',
  '/me',
  '/notifications',
  '/reconsent',
  '/settings',
  '/support',
] as const;

const safeSegment = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/;

export function normalizeLoginRedirectTarget(value: string | null | undefined): string {
  const target = value?.trim();
  if (!target?.startsWith('/')) return AUTH_ARRIVAL_PATH;

  const segments = target.slice(1).split('/');
  if (!segments.every((segment) => safeSegment.test(segment))) return AUTH_ARRIVAL_PATH;

  const root = `/${segments[0]}`;
  return LOGIN_RETURN_PATH_ROOTS.some((allowed) => allowed === root) ? target : AUTH_ARRIVAL_PATH;
}

/** The login screen's address that comes back to `target` afterwards (a signed-in page reached without a session). */
export function loginPathFor(target: string): string {
  return `/login?${new URLSearchParams({ next: target })}`;
}
