import 'server-only';

import { cookies } from 'next/headers';
import { resolveAuthCookieNames } from '@/config/auth-cookie.config';

/** Whether the request carries a login cookie. It only says a login may be there; the session check decides. */
export async function mayBeSignedIn(): Promise<boolean> {
  const store = await cookies();
  return Object.values(resolveAuthCookieNames()).some((name) => store.has(name));
}
