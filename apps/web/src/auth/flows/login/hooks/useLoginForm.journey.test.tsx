import type { LoginResponse } from '@repo/account-contract';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  watchJourneyScreen,
  type JourneyScreenSignals,
} from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import { useLoginForm, type LoginFn } from './useLoginForm';

vi.mock('@/observability/journey/journey-signal.client', () => ({
  sendJourneySignal: vi.fn(),
  watchJourneyScreen: vi.fn(() => vi.fn()),
}));
vi.mock('@/observability/sentry/action-span', () => ({
  withActionSpan: vi.fn((_name: string, action: () => Promise<unknown>) => action()),
}));

const mockWatch = vi.mocked(watchJourneyScreen);
const mockSpan = vi.mocked(withActionSpan);

function watched(): JourneyScreenSignals {
  expect(mockWatch).toHaveBeenCalledTimes(1);
  return mockWatch.mock.calls[0]![0];
}

function renderLogin(onLogin: LoginFn) {
  const view = renderHook(() => useLoginForm({ onLogin, watchJourney: true }));
  act(() => {
    view.result.current.setEmail('student@kangwon.ac.kr');
    view.result.current.setPassword('password123');
  });
  return view;
}

describe('login form journey signals and action span', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('watches the login screen once: entered, and left until a login goes to the service', async () => {
    const onLogin = vi.fn<LoginFn>(
      async () => ({ success: false, code: 'AUTH_INVALID' }) as LoginResponse,
    );
    const { result, unmount } = renderLogin(onLogin);

    const signals = watched();
    expect(signals.entered()).toBe('login_entered');
    expect(signals.left()).toBe('login_left');

    await act(async () => {
      result.current.handleSubmit();
    });

    expect(signals.left()).toBeNull();
    unmount();
    expect(mockWatch.mock.results[0]!.value).toHaveBeenCalledTimes(1);
  });

  it('a submit the form itself refuses is still leaving before the submit', async () => {
    const onLogin = vi.fn<LoginFn>();
    const { result } = renderHook(() => useLoginForm({ onLogin, watchJourney: true }));

    await act(async () => {
      result.current.handleSubmit();
    });

    expect(onLogin).not.toHaveBeenCalled();
    expect(mockSpan).not.toHaveBeenCalled();
    expect(watched().left()).toBe('login_left');
  });

  it('watches nothing until the page says so, then watches the screen from then on', () => {
    const onLogin = vi.fn<LoginFn>();
    const { rerender } = renderHook(
      ({ watchJourney }: { watchJourney?: boolean }) => useLoginForm({ onLogin, watchJourney }),
      { initialProps: {} },
    );

    expect(mockWatch).not.toHaveBeenCalled();

    rerender({ watchJourney: false });
    expect(mockWatch).not.toHaveBeenCalled();

    rerender({ watchJourney: true });
    expect(watched().entered()).toBe('login_entered');
  });

  it('runs the login call inside the login action span, which reads only the outcome', async () => {
    const onLogin = vi.fn<LoginFn>(async () => ({ success: true }) as LoginResponse);
    const { result } = renderLogin(onLogin);

    await act(async () => {
      result.current.handleSubmit();
    });

    expect(mockSpan).toHaveBeenCalledTimes(1);
    const [name, , outcomeOf] = mockSpan.mock.calls[0]!;
    expect(name).toBe('auth.login.submit');
    expect(onLogin).toHaveBeenCalledWith('student@kangwon.ac.kr', 'password123', false);
    expect(outcomeOf({ success: true })).toBe('success');
    expect(outcomeOf({ success: false, code: 'AUTH_INVALID' })).toBe('rejected');
  });
});
