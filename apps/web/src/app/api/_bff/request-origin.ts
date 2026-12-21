import type { NextRequest, NextResponse } from 'next/server';
import { getWebEnv } from '@/config/env';
import { buildSafeBffErrorResponse } from './security';

export type RequestOriginInspection =
  | { trusted: true }
  | {
      trusted: false;
      reason: 'CROSS_SITE_FETCH_METADATA' | 'ORIGIN_MISMATCH' | 'REFERER_MISMATCH';
    };

function readHeaderOrigin(value: string | null): string | null {
  if (!value) {
    return null;
  }
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** Whether the browser says another site sent the request. A request without any of the three headers is trusted. */
export function inspectRequestOrigin(request: NextRequest): RequestOriginInspection {
  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
  if (fetchSite === 'cross-site') {
    return { trusted: false, reason: 'CROSS_SITE_FETCH_METADATA' };
  }

  const expectedOrigin = new URL(getWebEnv().appUrl).origin;
  const origin = readHeaderOrigin(request.headers.get('origin'));
  if (origin && origin !== expectedOrigin) {
    return { trusted: false, reason: 'ORIGIN_MISMATCH' };
  }

  if (!origin) {
    const refererOrigin = readHeaderOrigin(request.headers.get('referer'));
    if (refererOrigin && refererOrigin !== expectedOrigin) {
      return { trusted: false, reason: 'REFERER_MISMATCH' };
    }
  }

  return { trusted: true };
}

/** The refusal for a write from another site. An `Origin` that is not an address, such as `null`, is refused too. */
export function refuseForeignOrigin(request: NextRequest): NextResponse | undefined {
  const origin = request.headers.get('origin');
  const unreadableOrigin = origin !== null && readHeaderOrigin(origin) === null;
  if (!unreadableOrigin && inspectRequestOrigin(request).trusted) {
    return undefined;
  }
  return buildSafeBffErrorResponse('FORBIDDEN_ORIGIN', 403);
}
