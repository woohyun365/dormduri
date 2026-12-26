import 'server-only';

import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import {
  resolveAuthCookieNames,
  resolveRestrictedMarkCookieName,
} from '@/config/auth-cookie.config';
import { RestrictedMarkProvider } from './hooks/restrictedMark';

/**
 * Whether the last answer about the login of this request was a restriction. A mark without a login cookie is what a
 * login that ended with the browser left, and counts for nothing: the next person at that computer may be someone else.
 */
export async function isMarkedRestricted(): Promise<boolean> {
  const store = await cookies();
  const login = Object.values(resolveAuthCookieNames()).some((name) => store.has(name));
  if (!login) return false;
  return store.has(resolveRestrictedMarkCookieName());
}

/**
 * Tells a layout's pages about the mark, so that a suspended or banned member's page starts in their frame
 * (docs/policies/authentication.md AU-R164). It decides nothing else: the session check and the API say what the member
 * may open.
 */
export async function RestrictedMark({ children }: { readonly children: ReactNode }) {
  return (
    <RestrictedMarkProvider marked={await isMarkedRestricted()}>{children}</RestrictedMarkProvider>
  );
}
