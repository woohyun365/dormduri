import { AUTH_ACCOUNT_RESTRICTED_CODE } from '@repo/account-contract';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loginCopy } from '@/screens/auth/login';
import { useLoginForm } from '../useLoginForm';

// What the login form shows when the service answers the right password of a suspended or banned account (AU-R40),
// through the real client and the result mapping. The BFF passes the restriction with its own code only
// (app/api/auth/login/route.ts) and the service sends it with HTTP 200.
async function loginAnswered(
  body: object,
  options: Parameters<typeof useLoginForm>[0] = undefined,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );
  const { result } = renderHook(() => useLoginForm(options));
  act(() => {
    result.current.setEmail('student@kangwon.ac.kr');
    result.current.setPassword('password123');
  });
  await act(async () => {
    result.current.handleSubmit();
  });
  return result.current;
}

const answer = (restriction?: object) => ({
  success: false,
  code: AUTH_ACCOUNT_RESTRICTED_CODE,
  error: '이용이 제한된 계정이에요.',
  userActionable: false,
  ...(restriction ? { restriction } : {}),
});

describe('restricted login answers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' },
    { status: 'SUSPENDED', suspendedUntil: null },
    { status: 'BANNED' },
  ])(
    '%j without a session shows the restriction, and the member can try again',
    async (restriction) => {
      const form = await loginAnswered(answer(restriction));

      expect(form.uiError).toEqual({ status: 'restricted', message: loginCopy.restricted });
      expect(form.isSubmitDisabled).toBe(false);
    },
  );

  // AU-R164: the restricted session goes to the restriction's page, or to a target that is open to it, and before the
  // reconsent the member owes.
  it.each([
    ['the arrival screen', undefined, '/restricted'],
    ['a page the restriction closes', '/settings', '/restricted'],
    ['an inquiry', '/support/inquiries/t1', '/support/inquiries/t1'],
  ] as const)('a login meant for %s goes on to %s', async (_name, redirectTarget, target) => {
    const onSuccess = vi.fn();
    const form = await loginAnswered(
      { success: true, restriction: { status: 'BANNED' }, reconsentRequired: true },
      { redirectTarget, onSuccess },
    );

    expect(onSuccess).toHaveBeenCalledExactlyOnceWith(target);
    expect(form.uiError).toBeNull();
  });

  it.each([
    ['without a restriction', answer()],
    ['with a restriction the contract does not know', answer({ status: 'DELETED' })],
  ])('the restriction code %s is the server sentence', async (_name, body) => {
    const form = await loginAnswered(body);

    expect(form.uiError).toEqual({ status: 'server-error', message: loginCopy.server });
    expect(form.isSubmitDisabled).toBe(false);
  });
});
