import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SignupResponse } from '@repo/account-contract';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import {
  sendJourneySignal,
  watchJourneyScreen,
  type JourneyScreenSignals,
} from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import type { SignupAccountData } from '@/screens/auth/signup';
import { ALL_CONSENT_CHECKS } from '@/screens/auth/model/signupConsent';
import { useSignupFlow, type SignupFn } from './useSignupFlow';

vi.mock('@/observability/journey/journey-signal.client', () => ({
  sendJourneySignal: vi.fn(),
  watchJourneyScreen: vi.fn(() => vi.fn()),
}));
vi.mock('@/observability/sentry/action-span', () => ({
  withActionSpan: vi.fn((_name: string, action: () => Promise<unknown>) => action()),
}));

const mockSend = vi.mocked(sendJourneySignal);
const mockWatch = vi.mocked(watchJourneyScreen);
const mockSpan = vi.mocked(withActionSpan);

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
  const view = renderHook(() => useSignupFlow({ signup, watchJourney: true }));
  return { ...view, flow: () => view.result.current };
}

function watched(): JourneyScreenSignals {
  expect(mockWatch).toHaveBeenCalledTimes(1);
  return mockWatch.mock.calls[0]![0];
}

function sentSteps(): string[] {
  return mockSend.mock.calls.map(([step]) => step);
}

describe('signup flow journey signals and action span', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('watches the page once from the email step, and sends each step the member reaches', () => {
    const { flow } = renderFlow();
    const signals = watched();
    expect(signals.entered()).toBe('signup_email_verification_entered');
    expect(signals.left()).toBe('signup_email_verification_left');

    act(() => flow().verifyEmail('student@kangwon.ac.kr'));
    act(() => flow().goNext());
    act(() => flow().goNext());

    expect(sentSteps()).toEqual([
      'signup_legal_consent_entered',
      'signup_account_credentials_entered',
      'signup_academic_identity_entered',
    ]);
    expect(signals.left()).toBe('signup_academic_identity_left');
    expect(mockWatch).toHaveBeenCalledTimes(1);
  });

  it('going back is reaching that step again, not leaving', () => {
    const { flow } = renderFlow();
    act(() => flow().verifyEmail('student@kangwon.ac.kr'));
    act(() => flow().goBack());

    expect(sentSteps()).toEqual([
      'signup_legal_consent_entered',
      'signup_email_verification_entered',
    ]);
    expect(watched().left()).toBe('signup_email_verification_left');
  });

  it('sends and watches nothing until the page says so, then watches from the step the member stands on', () => {
    const signup = vi.fn<SignupFn>();
    const view = renderHook(
      ({ watchJourney }: { watchJourney?: boolean }) => useSignupFlow({ signup, watchJourney }),
      { initialProps: {} },
    );

    act(() => view.result.current.verifyEmail('student@kangwon.ac.kr'));
    view.rerender({ watchJourney: false });

    expect(mockSend).not.toHaveBeenCalled();
    expect(mockWatch).not.toHaveBeenCalled();

    view.rerender({ watchJourney: true });
    const signals = watched();
    expect(mockSend).not.toHaveBeenCalled();
    expect(signals.entered()).toBe('signup_legal_consent_entered');

    act(() => view.result.current.goBack());
    expect(sentSteps()).toEqual(['signup_email_verification_entered']);
  });

  it('runs the signup inside the signup action span, and has nothing to send once signup is complete', async () => {
    const signup = vi.fn<SignupFn>(async () => ({ success: true }) as SignupResponse);
    const { flow, unmount } = renderFlow(signup);
    act(() => flow().verifyEmail('student@kangwon.ac.kr'));
    act(() => flow().readDocuments(seedActiveLegalDocumentsBundle()));
    act(() => flow().changeChecks(ALL_CONSENT_CHECKS));
    act(() => flow().goNext());
    act(() => flow().changeAccount(FILLED_ACCOUNT));
    act(() => flow().goNext());

    await act(async () => {
      await flow().submit();
    });

    expect(flow().state.currentStepId).toBe('COMPLETE');
    expect(mockSpan).toHaveBeenCalledTimes(1);
    const [name, , outcomeOf] = mockSpan.mock.calls[0]!;
    expect(name).toBe('auth.signup.submit');
    expect(signup).toHaveBeenCalledTimes(1);
    expect(outcomeOf({ success: true })).toBe('success');
    expect(outcomeOf({ success: false, code: 'AUTH_SIGNUP_CONFLICT' })).toBe('rejected');
    expect(sentSteps()).not.toContain('signup_complete_entered');
    expect(watched().left()).toBeNull();
    unmount();
    expect(mockWatch.mock.results[0]!.value).toHaveBeenCalledTimes(1);
  });
});
