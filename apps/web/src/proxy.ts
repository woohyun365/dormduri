import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
  resolveRestrictedMarkCookieName,
} from '@/config/auth-cookie.config';
import {
  LEGAL_VERSION_CHECK_HEADER,
  checkLegalVersion,
  legalVersionAddressKind,
  type LegalVersionCheck,
} from '@/legal/api/legal-version-address.server';
import { AUTH_ARRIVAL_PATH, RESTRICTED_PATH } from '@/screens/auth';
import { servicePaths } from '@/screens/ui/model/servicePaths';

const AUTH_ROUTES = ['/login', '/signup', '/password-reset', '/find-email'] as const;
// The screens a signed-out member is sent to login from, with `next` naming the screen to come back to. The login
// screen's allow list (LOGIN_RETURN_PATH_ROOTS, src/screens/auth/model/loginRedirect.ts) holds their first segments and
// is kept by hand: src/app/protected-paths.test.ts compares the two. The help center home, the FAQ and the notices open
// without a login, so of the help center only the member's inquiries are here.
const PROTECTED_PREFIXES = [
  '/account',
  '/main',
  '/me',
  '/notifications',
  '/reconsent',
  '/restricted',
  '/settings',
  '/support/inquiries',
] as const;
// The one address whose query comes back after the login: the writing page opens with the kind, the appeal's record and
// the question read last. A name given once with a plain value is kept and anything else is left out, the shape the
// login screen's allow list takes back whole.
const RETURN_QUERY_PATH = '/support/inquiries/new';
const RETURN_QUERY_NAMES = ['category', 'appeal', 'related', 'faq'] as const;
const RETURN_QUERY_VALUE = /^[A-Za-z0-9._~-]+$/;
const AUTH_COOKIE_NAMES = [
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
] as const;

// A legal route: Proxy drops a request's own version mark, then checks a version address before the page renders and
// marks the request with what it found (src/legal/api/legal-version-address.server.ts, #1018). A missing version
// answers 404 and the page draws it in its server HTML; a check the API did not answer sends the page to its kept copy.
// A client navigation's RSC request is not checked; the page's own read answers it.
async function legalRoute(request: NextRequest): Promise<NextResponse | null> {
  const kind = legalVersionAddressKind(request.nextUrl.pathname);
  if (kind === null) return null;

  const headers = new Headers(request.headers);
  headers.delete(LEGAL_VERSION_CHECK_HEADER);
  const versions = request.nextUrl.searchParams.getAll('version');
  if (versions.length === 0 || request.headers.get('rsc') !== null) {
    return NextResponse.next({ request: { headers } });
  }

  let check: LegalVersionCheck = 'unanswered';
  try {
    check = await checkLegalVersion(kind, versions.length === 1 ? (versions[0] ?? '') : versions);
  } catch {
    // A check that cannot run (such as an invalid env) is one the API did not answer.
  }
  if (check === 'published') return NextResponse.next({ request: { headers } });
  headers.set(LEGAL_VERSION_CHECK_HEADER, check);
  if (check === 'missing') return NextResponse.next({ status: 404, request: { headers } });
  return NextResponse.next({ request: { headers } });
}

function returnTarget(pathname: string, query: URLSearchParams): string {
  if (pathname !== RETURN_QUERY_PATH) return pathname;
  const kept = RETURN_QUERY_NAMES.flatMap((name) => {
    const values = query.getAll(name);
    return values.length === 1 && RETURN_QUERY_VALUE.test(values[0] ?? '')
      ? [`${name}=${values[0]}`]
      : [];
  });
  return kept.length > 0 ? `${pathname}?${kept.join('&')}` : pathname;
}

export async function proxy(request: NextRequest) {
  const legal = await legalRoute(request);
  if (legal) return legal;

  const pathname = request.nextUrl.pathname;
  const isAuthRoute = AUTH_ROUTES.includes(pathname as (typeof AUTH_ROUTES)[number]);
  const isProtectedRoute = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const hasAuthTransport = AUTH_COOKIE_NAMES.some((name) => request.cookies.has(name));

  if (isProtectedRoute && !hasAuthTransport) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', returnTarget(pathname, request.nextUrl.searchParams));
    return NextResponse.redirect(loginUrl);
  }

  // The landing introduces the service to a visitor, with login and signup; a signed-in member goes to the arrival
  // screen instead (Owner 2026-12-18). The cookie only says a login may be there: the arrival screen checks the session,
  // and one that ended clears the cookies, after which the landing opens again.
  if (pathname === '/' && hasAuthTransport) {
    return NextResponse.redirect(new URL(AUTH_ARRIVAL_PATH, request.url));
  }

  // The inbox is closed to a suspended or banned member (AU-R164). A request with the mark their login left starts as the
  // restriction's page, at the address asked for: the mark picks what is drawn first, and that page's session check says
  // where the member goes (src/safety/hooks/useRestrictedOnly.ts). Answered here, the inbox itself stays a page the build
  // draws once for everyone else.
  if (
    pathname === servicePaths.notifications &&
    request.cookies.has(resolveRestrictedMarkCookieName())
  ) {
    const drawn = request.nextUrl.clone();
    drawn.pathname = RESTRICTED_PATH;
    return NextResponse.rewrite(drawn);
  }

  // Auth route redirect와 authoritative session 판정은 client session resolve가 담당한다.
  // 인증 판정에서 Proxy는 dependency 장애를 logout으로 오인하지 않도록 cookie 존재 여부만 optimistic gate로 사용한다.
  if (isAuthRoute || isProtectedRoute) {
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    // Legal documents: every request, so a request's own version mark is dropped even where a query condition would
    // not match (such as an empty `?version=`).
    '/terms',
    '/privacy',
    '/login',
    '/signup',
    '/password-reset',
    '/find-email',
    '/account/:path*',
    '/main/:path*',
    '/me/:path*',
    '/notifications/:path*',
    '/reconsent/:path*',
    '/restricted/:path*',
    '/settings/:path*',
    '/support/inquiries/:path*',
  ],
};
