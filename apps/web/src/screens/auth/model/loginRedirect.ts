import { AUTH_ARRIVAL_PATH } from './arrival';

// The screens a `next` may name after login: the protected screens a signed-out member is sent to login from
// (src/proxy.ts; src/app/protected-paths.test.ts compares the two lists), and the help center and the notices, which open
// without a login and have a login link of their own. Anything else lands on the arrival screen: another site, an API or
// auth path, an empty or dot segment, an encoded character, a backslash, and a query other than the writing page's own.
export const LOGIN_RETURN_PATH_ROOTS = [
  '/account',
  '/main',
  '/me',
  '/notices',
  '/notifications',
  '/reconsent',
  '/restricted',
  '/settings',
  '/support',
] as const;

const safeSegment = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/;

// The writing page of the help center is the one address that comes back with its query: the kind, the appeal's record
// and the question read last (src/proxy.ts sends the same names).
const QUERY_PATH = '/support/inquiries/new';
const queryNames = ['category', 'appeal', 'related', 'faq'];
const queryValue = /^[A-Za-z0-9._~-]+$/;

/** Whether every part is one of the names, given once, with a plain value; one part that is not refuses the whole. */
function isReturnQuery(path: string, query: string): boolean {
  if (path !== QUERY_PATH) return false;
  const pairs = query.split('&').map((part) => part.split('='));
  return (
    new Set(pairs.map(([name]) => name)).size === pairs.length &&
    pairs.every(
      ([name = '', value = '', ...rest]) =>
        rest.length === 0 && queryNames.includes(name) && queryValue.test(value),
    )
  );
}

export function normalizeLoginRedirectTarget(value: string | null | undefined): string {
  const target = value?.trim();
  if (!target?.startsWith('/')) return AUTH_ARRIVAL_PATH;

  const [path = '', ...queries] = target.split('?');
  if (queries.length > 1) return AUTH_ARRIVAL_PATH;
  if (queries[0] !== undefined && !isReturnQuery(path, queries[0])) return AUTH_ARRIVAL_PATH;

  const segments = path.slice(1).split('/');
  if (!segments.every((segment) => safeSegment.test(segment))) return AUTH_ARRIVAL_PATH;

  const root = `/${segments[0]}`;
  return LOGIN_RETURN_PATH_ROOTS.some((allowed) => allowed === root) ? target : AUTH_ARRIVAL_PATH;
}

/** The login screen's address that comes back to `target` afterwards (a signed-in page reached without a session). */
export function loginPathFor(target: string): string {
  return `/login?${new URLSearchParams({ next: target })}`;
}
