import 'server-only';

import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { resolveRestrictedMarkCookieName } from '@/config/auth-cookie.config';
import { RestrictedMarkProvider } from './hooks/restrictedMark';

/**
 * Tells a layout's pages whether the last answer about this login was a restriction, so that a suspended or banned
 * member's page starts in their frame (docs/policies/authentication.md AU-R164). It decides nothing else: the session
 * check and the API say what the member may open.
 */
export async function RestrictedMark({ children }: { readonly children: ReactNode }) {
  const marked = (await cookies()).has(resolveRestrictedMarkCookieName());
  return <RestrictedMarkProvider marked={marked}>{children}</RestrictedMarkProvider>;
}
