import { act, render, renderHook } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignupResponse } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import { sendEntrySignal, stopEntrySignals } from '@/observability/entry/entry-signal.client';
import type { SignupFn } from './hooks/useSignupFlow';
import { useSignupFlow } from './hooks/useSignupFlow';
import SignupPageClient from './SignupPageClient';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('next/image', () => ({
  default: ({ alt }: ImgHTMLAttributes<HTMLImageElement>) => <span>{alt}</span>,
  getImageProps: () => ({ props: {} }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useRedirectIfAuthenticated: vi.fn(),
}));
vi.mock('@/auth/api', () => ({ authApi: { signup: vi.fn() } }));
vi.mock('@/observability/entry/entry-signal.client', () => ({
  sendEntrySignal: vi.fn(),
  stopEntrySignals: vi.fn(),
}));
let flowSignup: SignupFn | undefined;
vi.mock('./hooks/useSignupFlow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hooks/useSignupFlow')>();
  return {
    ...actual,
    useSignupFlow: (options: Parameters<typeof actual.useSignupFlow>[0]) => {
      flowSignup = options.signup;
      return actual.useSignupFlow(options);
    },
  };
});

const session = (sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) =>
  vi
    .mocked(useRedirectIfAuthenticated)
    .mockReturnValue({ sessionStatus, cancelSessionCheck: vi.fn() });
const sent = () => vi.mocked(sendEntrySignal).mock.calls.map(([action]) => action);

describe('entry signals of the signup page', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it('tells that the page is open once the check finds a visitor, and nothing for a member', () => {
    session('loading');
    const { rerender } = render(<SignupPageClient />);
    session('authenticated');
    rerender(<SignupPageClient />);
    expect(sent()).toEqual([]);

    session('unauthenticated');
    rerender(<SignupPageClient />);
    expect(sent()).toEqual(['signup_opened']);
  });

  it('tells of the checked school email', () => {
    const { result } = renderHook(() => useSignupFlow({ signup: vi.fn() }));
    act(() => result.current.verifyEmail('student@kangwon.ac.kr'));
    expect(sent()).toEqual(['school_email_verified']);
  });

  it('stops the signals before the signup goes out, so no late answer brings the cookie back', async () => {
    session('unauthenticated');
    const order: string[] = [];
    vi.mocked(stopEntrySignals).mockImplementation(() => void order.push('stop'));
    vi.mocked(authApi.signup).mockImplementation(async () => {
      order.push('signup');
      return { success: true } as SignupResponse;
    });
    render(<SignupPageClient />);
    await flowSignup!({} as Parameters<SignupFn>[0]);

    expect(order).toEqual(['stop', 'signup']);
  });
});
