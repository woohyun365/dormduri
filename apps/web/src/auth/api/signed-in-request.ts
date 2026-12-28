import { invalidAnswer, refusalOf, type AccountResult } from './account-result';
import { requestJson } from './request-json';
import { withSessionRenewal } from './session-renewal';

type AnswerSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};
type RefusedBody = Record<string, unknown> & { retryAfterSeconds?: number };

// One signed-in call through the BFF, for the pages outside this directory: the answer the contract describes, or the
// refusal's status and code. Like the account calls (./account-client.ts) a 401 asks the session check once first, and
// a request that did not reach the BFF throws.
export function signedInRequest<T>(
  path: string,
  schema: AnswerSchema<T>,
  {
    method = 'GET',
    body,
    signal,
    besideCheck,
  }: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
    /** A call anyone may make, so it does not wait for the page's session check. */
    besideCheck?: boolean;
  } = {},
): Promise<AccountResult<T>> {
  const call = async (): Promise<AccountResult<T>> => {
    const { status, data, retryAfterSeconds } = await requestJson<RefusedBody>(path, {
      method,
      cache: 'no-store',
      signal,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
    const parsed = schema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : invalidAnswer;
  };
  // A read that ends with its page is the page's own; one without a signal was pressed.
  const waits = method === 'GET' && signal !== undefined;
  return withSessionRenewal(call, { signal, besideCheck, waits });
}
