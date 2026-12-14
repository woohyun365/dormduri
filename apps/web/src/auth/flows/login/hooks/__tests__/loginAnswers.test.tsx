import { AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE } from '@repo/account-contract';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loginCopy } from '@/screens/auth/login';
import { useLoginForm } from '../useLoginForm';

// Which sentence the login form shows for an answer, through the real client and the result mapping. The service names
// its own failures by code; whatever else comes back (a maintenance page, a closed path, an unknown code) is not the
// member's mistake and holds nothing.
async function loginAnswered(status: number, body: object | string, retryAfter?: string) {
  const html = typeof body === 'string';
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(html ? body : JSON.stringify(body), {
          status,
          headers: {
            'Content-Type': html ? 'text/html' : 'application/json',
            ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
          },
        }),
    ),
  );
  const { result } = renderHook(() => useLoginForm());
  act(() => {
    result.current.setEmail('student@kangwon.ac.kr');
    result.current.setPassword('password123');
  });
  await act(async () => {
    result.current.handleSubmit();
  });
  return result.current;
}

describe('login answers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      'a wrong email or password',
      200,
      { success: false, code: 'AUTH_INVALID_CREDENTIALS' },
      undefined,
      { status: 'invalid', message: loginCopy.invalidCredentials },
      false,
    ],
    [
      'a locked account',
      200,
      { success: false, code: 'AUTH_LOGIN_LOCKED', locked: true, remainingSeconds: 300 },
      undefined,
      { status: 'locked', message: loginCopy.locked, remainingSeconds: 300 },
      true,
    ],
    [
      'a request limit with its time in the body',
      429,
      { success: false, code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 42 },
      undefined,
      { status: 'throttled', message: loginCopy.throttled, retryAfterSeconds: 42 },
      true,
    ],
    [
      'a request limit with its time in the header',
      429,
      { success: false, code: 'TOO_MANY_REQUESTS' },
      '42',
      { status: 'throttled', message: loginCopy.throttled, retryAfterSeconds: 42 },
      true,
    ],
    [
      'password hashing over capacity',
      503,
      {
        success: false,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        retryAfterSeconds: 2,
      },
      '2',
      { status: 'capacity', message: loginCopy.capacity, retryAfterSeconds: 2 },
      true,
    ],
  ])('%s has its own sentence', async (_name, status, body, retryAfter, shown, held) => {
    const form = await loginAnswered(status, body, retryAfter);

    expect(form.uiError).toMatchObject(shown);
    expect(form.isSubmitDisabled).toBe(held);
  });

  const otherBodies = {
    'an HTML page': '<!doctype html><title>점검 중</title>',
    'a closed path': { status: 'coming-soon' },
    'a failure without a code': { success: false },
    'a restricted account': {
      success: false,
      code: 'AUTH_ACCOUNT_RESTRICTED',
      restriction: { status: 'BANNED' },
    },
    'an unknown code': { success: false, code: 'SOMETHING_ELSE' },
    'a service failure with a time': {
      success: false,
      code: 'AUTH_SERVICE_UNAVAILABLE',
      retryAfterSeconds: 60,
    },
  } satisfies Record<string, object | string>;
  const otherAnswers = [200, 400, 401, 403, 404, 413, 429, 500, 502, 503, 504].flatMap((status) =>
    Object.entries(otherBodies).flatMap(([name, body]) =>
      [undefined, '3600'].map((retryAfter) => [status, name, retryAfter, body] as const),
    ),
  );

  it.each(otherAnswers)(
    '%i with %s (Retry-After %s) is the server sentence and the member can try again',
    async (status, _name, retryAfter, body) => {
      const form = await loginAnswered(status, body, retryAfter);

      expect(form.uiError).toEqual({ status: 'server-error', message: loginCopy.server });
      expect(form.isSubmitDisabled).toBe(false);
    },
  );
});
