import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_VERIFICATION_GRANT_TTL_SECONDS, type SignupResponse } from '@repo/account-contract';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import { EMPTY_SIGNUP_ACCOUNT, type SignupAccountData } from '@/screens/auth/signup';
import { ALL_CONSENT_CHECKS, NO_CONSENT_CHECKS } from '@/screens/auth/model/signupConsent';
import { useSignupFlow, type SignupFn } from '../useSignupFlow';

const EMAIL = 'student@kangwon.ac.kr';
const FILLED_ACCOUNT = {
  nickname: '감자친구',
  password: 'password123',
  passwordConfirm: 'password123',
  campus: 'CHUNCHEON',
  gender: 'F',
  collegeCode: 'CHUNCHEON_IT',
  birthYear: 2005,
} as const satisfies SignupAccountData;

function renderFlow(signup: SignupFn = vi.fn<SignupFn>()) {
  return renderHook(() => useSignupFlow({ signup }));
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

  describe('while the signup is on its way when the lifetime of the proof ends', () => {
    function submitPastTheLifetime() {
      let answer!: (response: SignupResponse) => void;
      const view = renderFlow(() => new Promise((resolve) => (answer = resolve)));
      const flow = () => view.result.current;
      act(() => flow().verifyEmail(EMAIL));
      act(() => flow().readDocuments(seedActiveLegalDocumentsBundle()));
      act(() => flow().changeChecks(ALL_CONSENT_CHECKS));
      act(() => flow().goNext());
      act(() => flow().changeAccount(FILLED_ACCOUNT));
      act(() => flow().goNext());
      let sent!: Promise<unknown>;
      act(() => void (sent = flow().submit()));
      act(() => void vi.advanceTimersByTime(AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000));
      const settle = async (response: SignupResponse) => {
        await act(async () => {
          answer(response);
          await sent;
        });
        act(() => void vi.advanceTimersByTime(0));
      };
      return { flow, settle };
    }

    it('lets the answer decide, so a member who signed up sees the signup done under the own name', async () => {
      const { flow, settle } = submitPastTheLifetime();
      expect(flow().isSubmitting).toBe(true);

      await settle({ success: true } as SignupResponse);

      expect(flow().state.currentStepId).toBe('COMPLETE');
      expect(flow().account.nickname).toBe(FILLED_ACCOUNT.nickname);
    });

    it('starts over at the email once the signup was refused, whatever the refusal asks to fix', async () => {
      const { flow, settle } = submitPastTheLifetime();

      await settle({ success: false, code: 'AUTH_NICKNAME_ALREADY_TAKEN' });

      expect(flow().state).toMatchObject({
        currentStepId: 'EMAIL_VERIFICATION',
        recoveryReason: 'EMAIL_PROOF_EXPIRED',
      });
      expect(flow().account).toEqual(EMPTY_SIGNUP_ACCOUNT);
    });
  });
});
