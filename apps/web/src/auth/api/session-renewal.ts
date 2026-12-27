import { AUTH_ACCOUNT_RESTRICTED_CODE, AUTH_RECONSENT_REQUIRED_CODE } from '@repo/account-contract';
import type { AccountResult } from './account-result';
import { dropMemory, tellSession } from '../pageMemory';
import { authApi } from './client';
import { pageChecked } from './page-check';
import { checkingSession, loginChange, tellRestrictedRefusal } from './restricted-refusal';

/** How long the session check behind a refused call may take, as long as the pages' own check. */
export const SESSION_RENEWAL_TIMEOUT_MS = 3_000;

/** A signed-in call whose session check could not answer: a server failure for the screen, never a logout (AU-R54). */
export const sessionUnconfirmed = {
  ok: false,
  status: 502,
  code: 'AUTH_SESSION_UNAVAILABLE',
} as const;

// A signed-in call rides on the 15-minute access cookie, and only the session check renews it (AU-R16, AU-R76): the
// call's own BFF route answers 401 once that cookie expired, while the login itself still holds. So a 401 asks the
// session check once, which renews the cookies, and makes the call again when the check says signed in; the 401 stands
// only when the check says signed out. A check that could not answer, or took too long, leaves `sessionUnconfirmed`.
// A call refused while this tab changes its login (a password change) is made again with the new cookies instead, each
// time it happens: a check on the ended login would clear them.
// A call refused because the account is suspended or banned is told to the page's session check, whichever call it was;
// any other 403 is the caller's alone.
// A call waits for the page's own check while it runs (./page-check.ts), unless it is one anyone may make
// (`besideCheck`). What the tab kept of the member goes with a refusal that says the login is over, suspended or waiting
// for a reconsent.
export async function withSessionRenewal<T>(
  call: () => Promise<AccountResult<T>>,
  signal?: AbortSignal,
  { besideCheck = false }: { besideCheck?: boolean } = {},
): Promise<AccountResult<T>> {
  const checked = besideCheck || pageChecked();
  if (checked !== true && !(await checked)) return sessionUnconfirmed;
  const answer = await renewed(call, signal);
  if (answer.ok) return answer;
  const restricted = answer.status === 403 && answer.code === AUTH_ACCOUNT_RESTRICTED_CODE;
  const reconsent = answer.status === 403 && answer.code === AUTH_RECONSENT_REQUIRED_CODE;
  if (answer.status === 401 || restricted || reconsent) dropMemory();
  if (restricted) tellRestrictedRefusal();
  return answer;
}

async function renewed<T>(
  call: () => Promise<AccountResult<T>>,
  signal: AbortSignal | undefined,
): Promise<AccountResult<T>> {
  let answer = await call();
  let checked = false;
  while (!answer.ok && answer.status === 401) {
    const change = loginChange();
    if (change) {
      await change;
    } else {
      if (checked) return answer;
      const check = await checkingSession(() => checkSession(signal));
      if (check === 'unauthenticated') return answer;
      if (check === 'unavailable') return sessionUnconfirmed;
      checked = true;
    }
    answer = await call();
  }
  return answer;
}

async function checkSession(signal: AbortSignal | undefined) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timeoutId = setTimeout(stop, SESSION_RENEWAL_TIMEOUT_MS);
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const session = await authApi.resolveSession(controller.signal);
    tellSession(session);
    return session.status;
  } catch {
    return 'unavailable' as const;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', stop);
  }
}
