import { AUTH_ACCOUNT_RESTRICTED_CODE, AUTH_RECONSENT_REQUIRED_CODE } from '@repo/account-contract';
import type { AccountResult } from './account-result';
import { dropMemory } from '../pageMemory';
import { loginChange, tellRestrictedRefusal } from './restricted-refusal';
import { askSession, sessionChecked, sessionCheckRuns } from './session-check';

/** A signed-in call whose session check gave no answer: a failure for the screen, never a logout (AU-R54). */
export const sessionUnconfirmed = {
  ok: false,
  status: 502,
  code: 'AUTH_SESSION_UNAVAILABLE',
} as const;

type How = {
  signal?: AbortSignal;
  /** A call anyone may make, so it does not wait for the page's session check. */
  besideCheck?: boolean;
  /** What a page reads by itself: it waits for the session check as long as that takes. */
  waits?: boolean;
};

// A signed-in call rides on the 15-minute access cookie, and only the session check renews it (AU-R16, AU-R76): the
// call's own BFF route answers 401 once that cookie expired, while the login itself still holds. So a 401 asks the
// session check once, which renews the cookies, and makes the call again when the check says signed in; the 401 stands
// only when the check says signed out. What a page reads by itself (`waits`) waits for that answer behind the page. What
// the member pressed does not: once an attempt of the check failed it is `sessionUnconfirmed`, told where they pressed.
// A call refused while this tab changes its login (a password change) is made again with the new cookies instead, each
// time it happens: a check on the ended login would clear them.
// A call refused because the account is suspended or banned is told to the page's session check, whichever call it was;
// any other 403 is the caller's alone.
// A call waits for a check that runs (./session-check.ts), unless it is one anyone may make (`besideCheck`). What the tab
// kept of the member goes with a refusal that says the login is over, suspended or waiting for a reconsent.
export async function withSessionRenewal<T>(
  call: () => Promise<AccountResult<T>>,
  { signal, besideCheck = false, waits = false }: How = {},
): Promise<AccountResult<T>> {
  const how = { signal, once: !waits };
  const checked = besideCheck || sessionChecked(how);
  if (checked !== true && !(await checked)) return sessionUnconfirmed;
  const answer = await renewed(call, how);
  if (answer.ok) return answer;
  const restricted = answer.status === 403 && answer.code === AUTH_ACCOUNT_RESTRICTED_CODE;
  const reconsent = answer.status === 403 && answer.code === AUTH_RECONSENT_REQUIRED_CODE;
  if (answer.status === 401 || restricted || reconsent) dropMemory();
  if (restricted) tellRestrictedRefusal();
  return answer;
}

async function renewed<T>(
  call: () => Promise<AccountResult<T>>,
  how: { signal?: AbortSignal; once: boolean },
): Promise<AccountResult<T>> {
  let answer = await call();
  let checked = false;
  while (!answer.ok && answer.status === 401) {
    const change = loginChange();
    if (change) {
      await change;
    } else {
      if (checked) return answer;
      // One that ran already may have been asked before the cookie expired, and have renewed nothing.
      const joined = sessionCheckRuns();
      const session = await askSession(how);
      if (session?.status === 'unauthenticated') return answer;
      if (session === null) {
        // Cut for a request that changes the login: its new cookies answer this call.
        if (loginChange()) continue;
        return sessionUnconfirmed;
      }
      checked = !joined;
    }
    answer = await call();
  }
  return answer;
}
