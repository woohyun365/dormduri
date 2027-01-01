import { MAX_BFF_BODY_BYTES } from '@/bff/body-limit';
import type { BffErrorCode } from '@/bff/bff-errors';
import { SESSION_ACTIVITY_HEADER } from '@/bff/session-activity';

/**
 * Browser calls to this app's BFF (`/api/**`, README §3). The browser never calls the backoffice API.
 * `fetch` adds Origin and `Sec-Fetch-Site: same-origin`, which the BFF requires.
 */
export type BffResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: BffErrorCode | 'network_error' | 'body_too_large';
    };

const UNSURE_CODES: ReadonlySet<string> = new Set([
  'internal_error',
  'network_error',
  'upstream_invalid',
  'upstream_unavailable',
]);

/** After these failures the API may have done what was asked: only the answer was lost, so the page is read again. */
export const mayBeDone = (code: string) => UNSURE_CODES.has(code);

/**
 * Fired after a BFF call reached the API with the session (the BFF says so with
 * SESSION_ACTIVITY_HEADER), so the idle countdown starts over.
 */
export const SESSION_ACTIVITY_EVENT = 'backoffice:session-activity';

/**
 * Fired when the BFF answers 401 `session_required`: the API no longer knows the session or the cookie is gone (a role
 * revoke, a deactivation or a logout in another window, README §4). The console shell shows the closed notice; the
 * event carries nothing, so the screen never learns why.
 */
export const SESSION_CLOSED_EVENT = 'backoffice:session-closed';

/** The BFF gives the API ten seconds, so past this the answer was lost on the way. */
const READ_TIMEOUT_MS = 15_000;

/** A read a screen waits in. One that is never answered ends too, which is safe to say only of a read. */
export function readBff<T>(path: `/api/${string}`): Promise<BffResult<T>> {
  return postBff<T>(path, undefined, AbortSignal.timeout(READ_TIMEOUT_MS));
}

export async function postBff<T = undefined>(
  path: `/api/${string}`,
  body?: unknown,
  signal?: AbortSignal,
): Promise<BffResult<T>> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  // The BFF would stop reading a larger body and answer a generic invalid_request; say the reason instead.
  if (text !== undefined && new TextEncoder().encode(text).length > MAX_BFF_BODY_BYTES) {
    return { ok: false, status: 0, code: 'body_too_large' };
  }
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: text === undefined ? undefined : { 'content-type': 'application/json' },
      body: text,
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    });
  } catch {
    return { ok: false, status: 0, code: 'network_error' };
  }
  if (response.headers.get(SESSION_ACTIVITY_HEADER) === '1') {
    window.dispatchEvent(new Event(SESSION_ACTIVITY_EVENT));
  }
  if (response.ok) {
    try {
      const data = response.status === 204 ? undefined : ((await response.json()) as T);
      return { ok: true, data: data as T };
    } catch (error) {
      // The answer broke off on its way, or it came whole and is not JSON. What was asked may be done all the same, so
      // neither code says it failed.
      return error instanceof SyntaxError
        ? { ok: false, status: response.status, code: 'upstream_invalid' }
        : { ok: false, status: 0, code: 'network_error' };
    }
  }
  let code: BffErrorCode | 'network_error' = 'internal_error';
  try {
    const parsed = (await response.json()) as { error?: { code?: BffErrorCode } };
    code = parsed.error?.code ?? code;
  } catch {
    // keep the generic code
  }
  if (response.status === 401 && code === 'session_required') {
    window.dispatchEvent(new Event(SESSION_CLOSED_EVENT));
  }
  return { ok: false, status: response.status, code };
}
