import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifyCodeResponse } from '@repo/account-contract';
import type { AuthCodeRequestResult } from '@/auth/api/auth-api.types';
import { useEmailCode } from '../useEmailCode';

// The code step of the account's email-code password change: the address is the account's own, shown partly hidden,
// so it is not the school-email field the other steps check before asking.
const SHOWN = 'st****@kangwon.ac.kr';

const request = vi.fn<(email: string) => Promise<AuthCodeRequestResult>>();
const verify = vi.fn<(email: string, code: string) => Promise<VerifyCodeResponse>>();

function renderAccountCode(checkAddress?: (address: string) => string) {
  return renderHook(() =>
    useEmailCode({
      email: SHOWN,
      ...(checkAddress ? { checkAddress } : {}),
      lifetimeSeconds: 600,
      request,
      verify,
      onVerified: vi.fn(),
    }),
  );
}

describe('useEmailCode for the account address', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    request.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('checks the school-email format by default, which a partly hidden address does not meet', async () => {
    const { result } = renderAccountCode();
    await act(async () => result.current.requestCode());

    expect(request).not.toHaveBeenCalled();
    expect(result.current.state.emailError).not.toBe('');
  });

  it('asks at once when the caller leaves the address unchecked, and shows it as asked for', async () => {
    const { result } = renderAccountCode(() => '');
    await act(async () => result.current.requestCode());

    expect(request).toHaveBeenCalledWith(SHOWN);
    expect(result.current.state.phase).toBe('code');
    expect(result.current.state.requestedEmail).toBe(SHOWN);
  });

  it('goes back to the start without moving the focus, keeping the resend wait', async () => {
    const { result } = renderAccountCode(() => '');
    await act(async () => result.current.requestCode());
    const focusBefore = result.current.state.focus;

    act(() => result.current.reset());

    expect(result.current.state.phase).toBe('request');
    expect(result.current.state.code).toBe('');
    expect(result.current.state.focus).toBe(focusBefore);
    expect(result.current.state.requestWaitSeconds).toBeGreaterThan(0);
  });

  it('drops a check answer that comes after the reset', async () => {
    let answer!: (value: VerifyCodeResponse) => void;
    verify.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const onVerified = vi.fn();
    const { result } = renderHook(() =>
      useEmailCode({
        email: SHOWN,
        checkAddress: () => '',
        lifetimeSeconds: 600,
        request,
        verify,
        onVerified,
      }),
    );
    await act(async () => result.current.requestCode());
    act(() => result.current.changeCode('123456'));
    act(() => result.current.verifyCode());
    act(() => result.current.reset());
    await act(async () => answer({ success: true }));

    expect(onVerified).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe('request');
  });
});
