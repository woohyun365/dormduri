import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
} from '@/config/auth-cookie.config';
import {
  LEGAL_VERSION_CHECK_HEADER,
  checkLegalVersion,
  legalVersionAddressKind,
  type LegalVersionCheck,
} from '@/legal/api/legal-version-address.server';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';

const AUTH_ROUTES = ['/login', '/signup', '/password-reset'] as const;
// The screens a signed-out member is sent to login from, with `next` naming the screen to come back to. The login
// screen's allow list (LOGIN_RETURN_PATH_ROOTS, src/screens/auth/model/loginRedirect.ts) is the same list, kept by hand:
// proxy.test.ts checks that every root of that allow list is protected here, not that this list has no other root.
const PROTECTED_PREFIXES = [
  '/account',
  '/main',
  '/me',
  '/notifications',
  '/reconsent',
  '/settings',
  '/support',
] as const;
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

export async function proxy(request: NextRequest) {
  const legal = await legalRoute(request);
  if (legal) return legal;

  const pathname = request.nextUrl.pathname;
  const isAuthRoute = AUTH_ROUTES.includes(pathname as (typeof AUTH_ROUTES)[number]);
  const isProtectedRoute = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const hasAuthTransport = AUTH_COOKIE_NAMES.some((name) => request.cookies.has(name));

  if (isProtectedRoute && !hasAuthTransport) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // The landing introduces the service to a visitor, with login and signup; a signed-in member goes to the arrival
  // screen instead (Owner 2026-12-18). The cookie only says a login may be there: the arrival screen checks the session,
  // and one that ended clears the cookies, after which the landing opens again.
  if (pathname === '/' && hasAuthTransport) {
    return NextResponse.redirect(new URL(AUTH_ARRIVAL_PATH, request.url));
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
    '/account/:path*',
    '/main/:path*',
    '/me/:path*',
    '/notifications/:path*',
    '/reconsent/:path*',
    '/settings/:path*',
    '/support/:path*',
  ],
};
