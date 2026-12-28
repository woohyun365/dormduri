import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/auth/api';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import {
  watchJourneyScreen,
  type JourneyScreenSignals,
} from '@/observability/journey/journey-signal.client';
import { loginCopy } from '@/screens/auth/login';
import LoginPageClient from './LoginPageClient';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => ({ get: () => null }),
}));

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    className,
  }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: ImageSource }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={srcOf(src)} alt={alt} className={className} />
  ),
  getImageProps: ({ src, alt }: { src: ImageSource; alt: string }) => ({
    props: { src: srcOf(src), alt },
  }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useRedirectIfAuthenticated: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { login: vi.fn(), logout: vi.fn() },
}));

vi.mock('@/observability/journey/journey-signal.client', () => ({
  sendJourneySignal: vi.fn(),
  watchJourneyScreen: vi.fn(() => vi.fn()),
}));
vi.mock('@/observability/sentry/action-span', () => ({
  withActionSpan: vi.fn((_name: string, action: () => Promise<unknown>) => action()),
}));

const mockRedirectHook = vi.mocked(useRedirectIfAuthenticated);
const mockLogin = vi.mocked(authApi.login);
const mockWatch = vi.mocked(watchJourneyScreen);
const cancelSessionCheck = vi.fn();

function sessionIs(sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) {
  mockRedirectHook.mockReturnValue({ sessionStatus, cancelSessionCheck });
}

function watched(): JourneyScreenSignals {
  expect(mockWatch).toHaveBeenCalledTimes(1);
  return mockWatch.mock.calls[0]![0];
}

// The login page tells the form hook when the journey watches the screen: a signed-in member only passes through on
// the way to the arrival screen, so the screen is watched once the session check finds a visitor who is not signed in.
describe('LoginPageClient journey watch', () => {
  beforeEach(() => {
    mockLogin.mockResolvedValue({ success: false, code: 'AUTH_INVALID' });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('does not watch the screen for a signed-in member on the way to the arrival screen', () => {
    sessionIs('authenticated');
    render(<LoginPageClient />);

    expect(mockWatch).not.toHaveBeenCalled();
  });

  it('waits for the session check, and watches once it finds a visitor who is not signed in', () => {
    sessionIs('loading');
    const { rerender } = render(<LoginPageClient />);
    expect(mockWatch).not.toHaveBeenCalled();

    sessionIs('unauthenticated');
    rerender(<LoginPageClient />);

    expect(watched().entered()).toBe('login_entered');
  });

  it('watches the screen from the answer on, when the check has it only after a wait', () => {
    sessionIs('loading');
    const { rerender } = render(<LoginPageClient />);
    expect(mockWatch).not.toHaveBeenCalled();

    sessionIs('unauthenticated');
    rerender(<LoginPageClient />);
    expect(watched().entered()).toBe('login_entered');
  });

  it('a login sent before the check answers cuts the check, and the screen is watched from then on', async () => {
    sessionIs('loading');
    render(<LoginPageClient />);
    fireEvent.change(screen.getByLabelText(loginCopy.emailLabel), {
      target: { value: 'student@kangwon.ac.kr' },
    });
    fireEvent.change(screen.getByLabelText(loginCopy.passwordLabel), {
      target: { value: 'password123' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /로그인/ }));
    });

    expect(cancelSessionCheck).toHaveBeenCalledTimes(1);
    expect(mockLogin).toHaveBeenCalledTimes(1);
    const signals = watched();
    expect(signals.entered()).toBe('login_entered');
    expect(signals.left()).toBeNull();
  });
});
