import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import {
  watchJourneyScreen,
  type JourneyScreenSignals,
} from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import { passwordChangeCopy } from '@/screens/account/password';
import AccountPasswordPageClient from './AccountPasswordPageClient';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn(), leaveFor: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { logout: vi.fn() },
  accountApi: { changePassword: vi.fn() },
}));

vi.mock('@/observability/journey/journey-signal.client', () => ({
  sendJourneySignal: vi.fn(),
  watchJourneyScreen: vi.fn(() => vi.fn()),
}));
vi.mock('@/observability/sentry/action-span', () => ({
  withActionSpan: vi.fn((_name: string, action: () => Promise<unknown>) => action()),
}));

const mockSession = vi.mocked(useAuthSession);
const mockChange = vi.mocked(accountApi.changePassword);
const mockWatch = vi.mocked(watchJourneyScreen);
const mockSpan = vi.mocked(withActionSpan);

function sessionIs(status: ReturnType<typeof useAuthSession>['status']) {
  mockSession.mockReturnValue({
    user:
      status === 'authenticated'
        ? {
            id: 'u1',
            email: 'student@kangwon.ac.kr',
            nickname: '곰두리',
            gender: 'M',
            campus: 'CHUNCHEON',
          }
        : null,
    status,
    isLoading: status === 'loading',
    code: status === 'unavailable' ? 'AUTH_SESSION_UNAVAILABLE' : undefined,
    reconsentRequired: false,
    retry: vi.fn(),
    cancel: vi.fn(),
  });
}

function watched(): JourneyScreenSignals {
  expect(mockWatch).toHaveBeenCalledTimes(1);
  return mockWatch.mock.calls[0]![0];
}

async function change(current: string, next: string) {
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.currentLabel), {
    target: { value: current },
  });
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.label), { target: { value: next } });
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.confirmLabel), {
    target: { value: next },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.submit }));
  });
}

describe('AccountPasswordPageClient journey signals and action span', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('watches the change screen only once the session check says signed in', () => {
    sessionIs('loading');
    const { rerender } = render(<AccountPasswordPageClient />);
    expect(mockWatch).not.toHaveBeenCalled();

    sessionIs('authenticated');
    rerender(<AccountPasswordPageClient />);

    const signals = watched();
    expect(signals.entered()).toBe('password_change_entered');
    expect(signals.left()).toBe('password_change_left');
  });

  it('a signed-out visitor sent to the login screen sends nothing', () => {
    sessionIs('unauthenticated');
    render(<AccountPasswordPageClient />);

    expect(mockWatch).not.toHaveBeenCalled();
  });

  it('runs the change inside the change action span; leaving after it is not leaving before the submit', async () => {
    sessionIs('authenticated');
    mockChange.mockResolvedValue({ ok: true, data: null });
    const { unmount } = render(<AccountPasswordPageClient />);

    await change('current-password-1', 'new-password-22');

    expect(mockSpan).toHaveBeenCalledTimes(1);
    const [name, , outcomeOf] = mockSpan.mock.calls[0]!;
    expect(name).toBe('auth.password_change.submit');
    expect(mockChange).toHaveBeenCalledWith('current-password-1', 'new-password-22');
    expect(outcomeOf({ ok: true, data: null })).toBe('success');
    expect(outcomeOf({ ok: false })).toBe('rejected');
    expect(watched().left()).toBeNull();
    unmount();
    expect(mockWatch.mock.results[0]!.value).toHaveBeenCalledTimes(1);
  });

  it('fields the page itself refuses are still leaving before the submit', async () => {
    sessionIs('authenticated');
    render(<AccountPasswordPageClient />);

    await change('', 'new-password-22');

    expect(mockChange).not.toHaveBeenCalled();
    expect(mockSpan).not.toHaveBeenCalled();
    expect(watched().left()).toBe('password_change_left');
  });
});
