import type { RequestJsonResult } from './auth-api.types';
import { SERVER_ERROR_MESSAGE } from './error-mapper';

/**
 * How long the browser waits for the BFF. Longer than the BFF waits for the service (BFF_DEFAULT_TIMEOUT_MS), so the BFF's
 * own answer, and the login cookies it may carry, are not cut off on their way.
 */
export const BROWSER_CALL_LIMIT_MS = 10_000;

/**
 * One call to the BFF. A read ends after the browser's limit as a call that did not reach the BFF; anything else only with
 * `limitMs`, as the service may have carried it out.
 */
export async function requestJson<T>(
  path: string,
  {
    limitMs,
    signal,
    ...init
  }: Omit<RequestInit, 'signal'> & { signal?: AbortSignal; limitMs?: number },
): Promise<RequestJsonResult<T>> {
  const limit = limitMs ?? (init.method === 'GET' ? BROWSER_CALL_LIMIT_MS : undefined);
  if (limit === undefined) return ask(path, { ...init, signal });
  // Not AbortSignal.any: the browsers Next supports start before it (Safari 16.4, Chrome 111).
  const controller = new AbortController();
  const stop = () => controller.abort(signal?.reason);
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(
    () => controller.abort(new DOMException('no answer in time', 'TimeoutError')),
    limit,
  );
  try {
    return await ask(path, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function ask<T>(path: string, init: RequestInit): Promise<RequestJsonResult<T>> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
  });
  const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('Retry-After'));

  let data: T;
  try {
    data = (await response.json()) as T;
  } catch (error) {
    // Cut or lost on the way: no answer, unlike one that is no JSON.
    if (init.signal?.aborted || !(error instanceof SyntaxError)) throw error;
    data = {
      success: false,
      code: 'BFF_RESPONSE_INVALID',
      error: SERVER_ERROR_MESSAGE,
      userActionable: true,
    } as T;
  }

  return {
    status: response.status,
    data,
    headers: response.headers,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

export function parseRetryAfterSeconds(value: string | null): number | undefined {
  if (!value) return undefined;

  const numberValue = Number(value);
  if (!Number.isFinite(numberValue) || numberValue <= 0) {
    return undefined;
  }

  return Math.ceil(numberValue);
}
