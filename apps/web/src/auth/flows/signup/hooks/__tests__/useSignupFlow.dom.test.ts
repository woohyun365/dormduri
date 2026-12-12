import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_VERIFICATION_GRANT_TTL_SECONDS } from '@repo/account-contract';
import { EMPTY_SIGNUP_ACCOUNT } from '@/screens/auth/signup';
import { ALL_CONSENT_CHECKS, NO_CONSENT_CHECKS } from '@/screens/auth/model/signupConsent';
import { useSignupFlow } from '../useSignupFlow';

const EMAIL = 'student@kangwon.ac.kr';

function renderFlow() {
  return renderHook(() => useSignupFlow({ signup: vi.fn() }));
}

describe('useSignupFlow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts with every school field open, so the member picks each one', () => {
    const { result } = renderFlow();
    expect(result.current.account).toMatchObject({
      gender: null,
      campus: null,
      collegeCode: null,
      birthYear: null,
    });
    expect(result.current.hasProgress).toBe(false);
  });

  it('keeps the address alone when the lifetime of its proof ends', () => {
    const { result } = renderFlow();
    act(() => result.current.verifyEmail(EMAIL));
    act(() => result.current.changeChecks(ALL_CONSENT_CHECKS));
    act(() => result.current.changeAccount({ nickname: '감자친구', campus: 'CHUNCHEON' }));
    expect(result.current.state.currentStepId).toBe('LEGAL_CONSENT');

    act(() => void vi.advanceTimersByTime(AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000 - 1));
    expect(result.current.state.currentStepId).toBe('LEGAL_CONSENT');
    act(() => void vi.advanceTimersByTime(1));

    expect(result.current.state).toMatchObject({
      currentStepId: 'EMAIL_VERIFICATION',
      isEmailVerified: false,
      recoveryReason: 'EMAIL_PROOF_EXPIRED',
    });
    expect(result.current.email).toBe(EMAIL);
    expect(result.current.consent.checks).toEqual(NO_CONSENT_CHECKS);
    expect(result.current.account).toEqual(EMPTY_SIGNUP_ACCOUNT);
  });

  it('checks the proof again on the return from the background, where its timer may not have run', () => {
    const { result } = renderFlow();
    act(() => result.current.verifyEmail(EMAIL));

    vi.setSystemTime(Date.now() + AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));

    expect(result.current.state.recoveryReason).toBe('EMAIL_PROOF_EXPIRED');
  });
});
