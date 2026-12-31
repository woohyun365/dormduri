import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, type ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { foundLoginEmail, sendFoundLoginEmail } from '@/auth/foundLoginEmail';
import { useRedirectIfAuthenticated } from '@/auth/hooks';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { loginCopy } from '@/screens/auth/login';
import LoginPageClient, { LoginPageFallback } from '../LoginPageClient';

const mockReplace = vi.fn();
let nextTarget: string | null = null;
let resetStatus: string | null = null;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  useSearchParams: () => ({
    get: (key: string) => {
      if (key === 'next') return nextTarget;
      if (key === 'reset') return resetStatus;
      return null;
    },
  }),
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

const mockRedirectHook = vi.mocked(useRedirectIfAuthenticated);
const mockLogin = vi.mocked(authApi.login);
const mockLogout = vi.mocked(authApi.logout);
const cancelSessionCheck = vi.fn();

function sessionIs(sessionStatus: ReturnType<typeof useRedirectIfAuthenticated>['sessionStatus']) {
  mockRedirectHook.mockReturnValue({ sessionStatus, cancelSessionCheck });
}

const emailField = () => screen.getByLabelText(loginCopy.emailLabel);
const passwordField = () => screen.getByLabelText(loginCopy.passwordLabel);
const submitButton = () => screen.getByRole('button', { name: /로그인|계정 잠금 중/ });

async function submitWith(email: string, password: string) {
  fireEvent.change(emailField(), { target: { value: email } });
  fireEvent.change(passwordField(), { target: { value: password } });
  await act(async () => {
    fireEvent.click(submitButton());
  });
}

// The login page's controller: the session check, the form hook and the address decide what the login screen
// (src/screens/auth/components/LoginScreen.tsx) draws. Each case names the behavior it keeps.
describe('LoginPageClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    nextTarget = null;
    resetStatus = null;
    sessionIs('unauthenticated');
    mockLogin.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('shows the form while the session is checked, so a member who is not signed in can start at once', () => {
    sessionIs('loading');
    render(<LoginPageClient />);

    expect(emailField()).toBeEnabled();
    expect(submitButton()).toBeEnabled();
  });

  it('the first server HTML is the same screen with a form that takes no input yet', () => {
    const { container, rerender } = render(<LoginPageFallback />);
    expect(screen.getByRole('heading', { level: 1, name: loginCopy.title })).toBeInTheDocument();
    expect(container.querySelector('form')).toHaveAttribute('inert');

    rerender(<LoginPageClient />);
    expect(container.querySelector('form')).not.toHaveAttribute('inert');
  });

  it('opens with the address the email finding sent, once, and it can be changed', () => {
    sendFoundLoginEmail('student@kangwon.ac.kr');
    const first = render(
      <StrictMode>
        <LoginPageClient />
      </StrictMode>,
    );
    expect(emailField()).toHaveValue('student@kangwon.ac.kr');
    expect(passwordField()).toHaveValue('');
    expect(foundLoginEmail()).toBe('');
    fireEvent.change(emailField(), { target: { value: 'other@kangwon.ac.kr' } });
    expect(emailField()).toHaveValue('other@kangwon.ac.kr');
    first.unmount();

    render(<LoginPageClient />);
    expect(emailField()).toHaveValue('');
  });

  // A late answer of the check can renew or clear the auth cookies, undoing the ones the login just set.
  it('cuts a session check still running when it sends the login, and only then', async () => {
    sessionIs('loading');
    render(<LoginPageClient />);

    await act(async () => {
      fireEvent.click(submitButton());
    });
    expect(cancelSessionCheck).not.toHaveBeenCalled();

    await submitWith('student@kangwon.ac.kr', 'password123');
    expect(cancelSessionCheck).toHaveBeenCalledTimes(1);
    expect(cancelSessionCheck.mock.invocationCallOrder[0]).toBeLessThan(
      mockLogin.mock.invocationCallOrder[0]!,
    );
  });

  it('a member already signed in sees the form held while the session hook leaves for the arrival screen', () => {
    sessionIs('authenticated');
    render(<LoginPageClient />);

    expect(emailField()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    expect(screen.getByText(loginCopy.redirecting)).toHaveAttribute('role', 'status');
  });

  it('the form works while the login state is not confirmed, and nothing logs out', async () => {
    sessionIs('loading');
    render(<LoginPageClient />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen
        .queryAllByRole('status')
        .map((line) => line.textContent)
        .join(''),
    ).toBe('');
    expect(screen.queryByText(/로그인 상태를 확인하지 못했/)).toBeNull();

    await submitWith('student@kangwon.ac.kr', 'password123');

    expect(mockLogin).toHaveBeenCalledTimes(1);
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it('shows the password-reset notice only for reset=success', () => {
    resetStatus = 'success';
    const { unmount } = render(<LoginPageClient />);
    expect(screen.getByText(loginCopy.passwordResetComplete.description)).toBeInTheDocument();
    unmount();

    resetStatus = 'unknown';
    render(<LoginPageClient />);
    expect(screen.queryByText(loginCopy.passwordResetComplete.description)).toBeNull();
  });

  it('checks empty fields on submit, moves focus to the first and does not call login', async () => {
    render(<LoginPageClient />);

    await act(async () => {
      fireEvent.click(submitButton());
    });

    expect(emailField()).toHaveAttribute('aria-invalid', 'true');
    expect(passwordField()).toHaveAccessibleDescription('비밀번호를 입력해 주세요.');
    expect(emailField()).toHaveFocus();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  // The operations check account signs in on this screen and its address is not a school one (account.md AC-R20).
  it('sends an address outside the school domain to the service', async () => {
    mockLogin.mockResolvedValue({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
      error: '이메일 또는 비밀번호가 올바르지 않습니다.',
    });
    render(<LoginPageClient />);

    await submitWith('checker@example.com', 'wrongpass');

    expect(mockLogin).toHaveBeenCalledTimes(1);
    expect(emailField()).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.invalidCredentials);
  });

  it('logs in with what was typed and goes to the arrival screen when the address has no next', async () => {
    render(<LoginPageClient />);
    fireEvent.click(screen.getByRole('checkbox', { name: loginCopy.keepSignedIn }));

    await submitWith('student@kangwon.ac.kr', 'password123');

    expect(mockLogin).toHaveBeenCalledWith('student@kangwon.ac.kr', 'password123', true);
    expect(mockReplace).toHaveBeenCalledWith(AUTH_ARRIVAL_PATH);
    expect(submitButton()).toBeDisabled();
  });

  it('follows an allowed next and falls back to the arrival screen for any other', async () => {
    nextTarget = '/main';
    const { unmount } = render(<LoginPageClient />);
    await submitWith('student@kangwon.ac.kr', 'password123');
    expect(mockReplace).toHaveBeenLastCalledWith('/main');
    unmount();

    nextTarget = 'https://example.com/account';
    render(<LoginPageClient />);
    await submitWith('student@kangwon.ac.kr', 'password123');
    expect(mockReplace).toHaveBeenLastCalledWith(AUTH_ARRIVAL_PATH);
  });

  it('a failed login says one sentence that does not tell whether the account exists', async () => {
    mockLogin.mockResolvedValue({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
      error: '존재하지 않는 계정입니다.',
    });
    render(<LoginPageClient />);

    await submitWith('student@kangwon.ac.kr', 'wrongpass');

    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.invalidCredentials);
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.queryByText('존재하지 않는 계정입니다.')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('a lock holds the button with the time left, counts down and lets go for another email', async () => {
    mockLogin.mockResolvedValue({
      success: false,
      locked: true,
      remainingSeconds: 300,
      error: '반복된 로그인 실패로 계정이 잠겼어요.',
    });
    render(<LoginPageClient />);

    await submitWith('student@kangwon.ac.kr', 'wrongpass');

    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.locked);
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveAccessibleName(
      `${loginCopy.lockedSubmit} · ${loginCopy.remaining} 5분`,
    );

    act(() => {
      vi.advanceTimersByTime(28_000);
    });
    expect(submitButton()).toHaveAccessibleName(
      `${loginCopy.lockedSubmit} · ${loginCopy.remaining} 4분 32초`,
    );

    fireEvent.change(emailField(), { target: { value: 'other@kangwon.ac.kr' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(submitButton()).toBeEnabled();
  });

  // The service answers 503 with the queue's wait (about two seconds, AU-R120): not a lock, so the screen asks to
  // try again a little later and rests the button for that wait without a count (Owner 2026-12-12).
  it('a capacity wait (503) asks to try again a little later and frees the button after the service wait', async () => {
    mockLogin.mockResolvedValue({
      success: false,
      code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
      retryAfterSeconds: 2,
      error: '비밀번호 처리가 잠시 지연되고 있어요.',
    });
    render(<LoginPageClient />);

    await submitWith('student@kangwon.ac.kr', 'password123');

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(`${loginCopy.capacity}${loginCopy.retryLater}`);
    // The screen names its own action instead of repeating the API's sentence (Owner 2026-12-12).
    expect(alert).not.toHaveTextContent('비밀번호 처리가 잠시 지연되고 있어요.');
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveAccessibleName(loginCopy.submit);
    expect(emailField()).toHaveValue('student@kangwon.ac.kr');

    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(submitButton()).toBeEnabled();
  });

  // The login IP limits (429) tell the exact time left, so the button counts it down like the lock (Owner 2026-12-12).
  it('a network request limit (429) counts its time down on the button and frees it when it ends', async () => {
    mockLogin.mockResolvedValue({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      retryAfterSeconds: 42,
      error: '요청이 너무 많아요.',
    });
    render(<LoginPageClient />);

    await submitWith('student@kangwon.ac.kr', 'password123');

    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.throttled);
    expect(submitButton()).toHaveAccessibleName(
      `${loginCopy.throttledSubmit} · ${loginCopy.remaining} 42초`,
    );
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(submitButton()).toHaveAccessibleName(
      `${loginCopy.throttledSubmit} · ${loginCopy.remaining} 32초`,
    );
    act(() => {
      vi.advanceTimersByTime(32_000);
    });
    expect(submitButton()).toBeEnabled();
    expect(submitButton()).toHaveAccessibleName(loginCopy.submit);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(submitButton()).toHaveFocus();
  });

  it('a network failure keeps what was typed and lets the member try again', async () => {
    mockLogin.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<LoginPageClient />);

    await submitWith('student@kangwon.ac.kr', 'password123');

    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.network);
    expect(emailField()).toHaveValue('student@kangwon.ac.kr');
    expect(passwordField()).toHaveValue('password123');
    expect(submitButton()).toBeEnabled();

    await act(async () => {
      fireEvent.click(submitButton());
    });
    expect(mockLogin).toHaveBeenCalledTimes(2);
    expect(mockReplace).toHaveBeenCalledWith(AUTH_ARRIVAL_PATH);
  });

  it('a server failure is the server sentence, not the wrong-password one', async () => {
    mockLogin.mockResolvedValue({ success: false, code: 'AUTH_SERVICE_UNAVAILABLE', error: '' });
    render(<LoginPageClient />);

    await submitWith('student@kangwon.ac.kr', 'password123');

    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.server);
    expect(submitButton()).toBeEnabled();
  });
});
