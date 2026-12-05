import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
} from '@/config/auth-cookie.config';
import {
  LEGAL_VERSION_NOT_FOUND_HEADER,
  isMissingLegalVersion,
  legalVersionAddressKind,
} from '@/legal/api/legal-version-address.server';

const AUTH_ROUTES = ['/login', '/signup', '/password-reset'] as const;
const PROTECTED_PREFIXES = ['/main', '/notifications', '/support'] as const;
const AUTH_COOKIE_NAMES = [
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  PRODUCTION_AUTH_COOKIE_NAME,
  PRODUCTION_AUTH_RENEWAL_COOKIE_NAME,
] as const;

// A legal version address: a missing version answers 404 before the page renders, and the mark tells the page to
// draw the version-not-found page in its server HTML (src/legal/api/legal-version-address.server.ts, #1018). A
// client navigation's RSC request is not checked; the page's own notFound() answers it.
async function legalVersionAddress(request: NextRequest): Promise<NextResponse | null> {
  const kind = legalVersionAddressKind(request.nextUrl.pathname);
  const versions = request.nextUrl.searchParams.getAll('version');
  if (kind === null || versions.length === 0) return null;

  const headers = new Headers(request.headers);
  headers.delete(LEGAL_VERSION_NOT_FOUND_HEADER);
  let missing = false;
  if (request.headers.get('rsc') === null) {
    try {
      missing = await isMissingLegalVersion(
        kind,
        versions.length === 1 ? (versions[0] ?? '') : versions,
      );
    } catch {
      // A check that cannot run (such as an invalid env) leaves the answer to the page.
    }
  }
  if (!missing) return NextResponse.next({ request: { headers } });
  headers.set(LEGAL_VERSION_NOT_FOUND_HEADER, '1');
  return NextResponse.next({ status: 404, request: { headers } });
}

export async function proxy(request: NextRequest) {
  const legalVersion = await legalVersionAddress(request);
  if (legalVersion) return legalVersion;

  const pathname = request.nextUrl.pathname;
  const isAuthRoute = AUTH_ROUTES.includes(pathname as (typeof AUTH_ROUTES)[number]);
  const isProtectedRoute = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const hasAuthTransport = AUTH_COOKIE_NAMES.some((name) => request.cookies.has(name));

  if (isProtectedRoute && !hasAuthTransport) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  // Auth route redirect와 authoritative session 판정은 client session resolve가 담당한다.
  // Proxy는 dependency 장애를 logout으로 오인하지 않도록 cookie 존재 여부만 optimistic gate로 사용한다.
  if (isAuthRoute || isProtectedRoute) {
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Legal documents only at a version address.
    { source: '/terms', has: [{ type: 'query', key: 'version' }] },
    { source: '/privacy', has: [{ type: 'query', key: 'version' }] },
    '/login',
    '/signup',
    '/password-reset',
    '/main/:path*',
    '/notifications/:path*',
    '/support/:path*',
  ],
};
