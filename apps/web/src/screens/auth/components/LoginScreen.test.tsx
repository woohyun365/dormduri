import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import { legalLinkCopy } from '../model/frameCopy';
import { loginCopy } from '../model/loginCopy';
import { INITIAL_LOGIN_FORM_VALUES } from '../model/loginForm';
import { mapLoginRouteStatus } from '../model/loginRouteStatus';
import { LoginScreen, type LoginScreenProps } from './LoginScreen';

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

const ignore = () => {};

function props(overrides: Partial<LoginScreenProps> = {}): LoginScreenProps {
  return {
    values: INITIAL_LOGIN_FORM_VALUES,
    fieldErrors: {},
    uiError: null,
    routeStatus: null,
    sessionUnavailable: false,
    submitting: false,
    redirecting: false,
    locked: false,
    waiting: false,
    waitSeconds: 0,
    lastInvalidField: null,
    invalidSubmitCount: 0,
    onEmailChange: ignore,
    onPasswordChange: ignore,
    onRememberMeChange: ignore,
    onSubmit: ignore,
    ...overrides,
  };
}

const emailField = () => screen.getByLabelText(loginCopy.emailLabel);
const passwordField = () => screen.getByLabelText(loginCopy.passwordLabel);
const submitButton = () => screen.getByRole('button', { name: /로그인|계정 잠금 중/ });

// The login screen draws what its controller decides (src/auth/flows/login/LoginPageClient.tsx); the cases below
// are the screen's own part of each login state (a failed login, the lock, a wait, a failure that keeps the input
// and an unconfirmed login state).
describe('LoginScreen', () => {
  it('gives the fields the attributes browsers and password managers read', () => {
    render(<LoginScreen {...props()} />);

    expect(screen.getByRole('heading', { level: 1, name: loginCopy.title })).toBeInTheDocument();
    expect(emailField()).toHaveAttribute('type', 'email');
    expect(emailField()).toHaveAttribute('name', 'email');
    expect(emailField()).toHaveAttribute('inputmode', 'email');
    expect(emailField()).toHaveAttribute('autocomplete', 'username');
    expect(passwordField()).toHaveAttribute('type', 'password');
    expect(passwordField()).toHaveAttribute('autocomplete', 'current-password');
    expect(passwordField()).toHaveAttribute('autocapitalize', 'none');
    expect(passwordField()).toHaveAttribute('spellcheck', 'false');
    expect(emailField().closest('form')).toHaveAttribute('novalidate');
  });

  it('passes typing and pasting through without blocking either', () => {
    const onEmailChange = vi.fn();
    const onPasswordChange = vi.fn();
    render(<LoginScreen {...props({ onEmailChange, onPasswordChange })} />);

    expect(fireEvent.paste(passwordField())).toBe(true);
    fireEvent.change(emailField(), { target: { value: 'student@kangwon.ac.kr' } });
    fireEvent.change(passwordField(), { target: { value: 'pasted-secret' } });

    expect(onEmailChange).toHaveBeenCalledWith('student@kangwon.ac.kr');
    expect(onPasswordChange).toHaveBeenCalledWith('pasted-secret');
  });

  it('keeps the button on before a try and moves focus to the field a failed check names', () => {
    const { rerender } = render(<LoginScreen {...props()} />);
    expect(submitButton()).toBeEnabled();

    rerender(
      <LoginScreen
        {...props({
          fieldErrors: { password: '비밀번호를 입력해주세요.' },
          lastInvalidField: 'password',
          invalidSubmitCount: 1,
        })}
      />,
    );

    expect(passwordField()).toHaveFocus();
    expect(passwordField()).toHaveAttribute('aria-invalid', 'true');
    expect(passwordField()).toHaveAccessibleDescription('비밀번호를 입력해주세요.');
    expect(emailField()).not.toHaveAttribute('aria-invalid');
  });

  it('ties the keep-signed-in hint to its box', () => {
    const onRememberMeChange = vi.fn();
    render(<LoginScreen {...props({ onRememberMeChange })} />);

    const box = screen.getByRole('checkbox', { name: loginCopy.keepSignedIn });
    expect(box).toHaveAccessibleDescription(loginCopy.keepSignedInHint);
    fireEvent.click(box);
    expect(onRememberMeChange).toHaveBeenCalledWith(true);
  });

  it('a failed login is one sentence inside the form and the button stays on', () => {
    render(
      <LoginScreen
        {...props({ uiError: { status: 'invalid', message: loginCopy.invalidCredentials } })}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(loginCopy.invalidCredentials);
    expect(alert.closest('form')).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
  });

  it('the lock puts its time on the disabled button and says it in words, without repeating it aloud', () => {
    render(
      <LoginScreen
        {...props({
          uiError: { status: 'locked', message: loginCopy.locked, remainingSeconds: 300 },
          locked: true,
          waitSeconds: 272,
        })}
      />,
    );

    const button = submitButton();
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName(
      `${loginCopy.lockedSubmit} · ${loginCopy.remaining} 4분 32초`,
    );
    expect(within(button).getByText('4:32')).toHaveAttribute('aria-hidden', 'true');

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(loginCopy.locked);
    expect(button).toHaveAttribute('aria-describedby', alert.id);
    const spoken = within(alert).getByText(`${loginCopy.remaining} 4분 32초`);
    expect(spoken).toHaveAttribute('aria-live', 'off');
  });

  // The limit is per network (the login IP limits), and its time left is exact, so it holds the button like the
  // lock does (Owner 2026-12-12).
  it('a network request limit puts its exact time on the disabled button like the lock', () => {
    render(
      <LoginScreen
        {...props({
          uiError: { status: 'throttled', message: loginCopy.throttled, retryAfterSeconds: 60 },
          waiting: true,
          waitSeconds: 42,
        })}
      />,
    );

    const button = submitButton();
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName(
      `${loginCopy.throttledSubmit} · ${loginCopy.remaining} 42초`,
    );
    expect(within(button).getByText('0:42')).toHaveAttribute('aria-hidden', 'true');

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(loginCopy.throttled);
    expect(button).toHaveAttribute('aria-describedby', alert.id);
    expect(within(alert).getByText(`${loginCopy.remaining} 42초`)).toHaveAttribute(
      'aria-live',
      'off',
    );
  });

  // The capacity wait is the service's short queue wait (about two seconds), not a lock: no time is shown and the
  // button rests for that wait under its own name (Owner 2026-12-12).
  it('a wait for the password-hash capacity asks to try again a little later and rests the button', () => {
    render(
      <LoginScreen
        {...props({
          uiError: { status: 'capacity', message: loginCopy.capacity, retryAfterSeconds: 2 },
          waiting: true,
          waitSeconds: 2,
        })}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(`${loginCopy.capacity}${loginCopy.retryLater}`);
    expect(alert).not.toHaveTextContent(/\d초|\d:\d/);
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveAccessibleName(loginCopy.submit);
  });

  it('a network failure keeps what was typed and the button on for another try', () => {
    render(
      <LoginScreen
        {...props({
          values: { email: 'student@kangwon.ac.kr', password: 'typed-secret', rememberMe: true },
          uiError: { status: 'network-error', message: loginCopy.network },
        })}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(loginCopy.network);
    expect(emailField()).toHaveValue('student@kangwon.ac.kr');
    expect(passwordField()).toHaveValue('typed-secret');
    expect(screen.getByRole('checkbox', { name: loginCopy.keepSignedIn })).toBeChecked();
    expect(submitButton()).toBeEnabled();
  });

  it('an unconfirmed login state is one caution line in the form, with no retry and no logout', () => {
    render(<LoginScreen {...props({ sessionUnavailable: true })} />);

    const line = screen.getByText(loginCopy.sessionUnavailable).closest('[role="status"]');
    expect(line).toHaveTextContent(loginCopy.sessionUnavailable);
    expect(line?.closest('form')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /다시 확인|로그아웃/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /로그아웃/ })).toBeNull();
    expect(emailField()).toBeEnabled();
    expect(submitButton()).toBeEnabled();
  });

  it('shows the password-reset notice in the form until a try has a result', () => {
    const routeStatus = mapLoginRouteStatus('success');
    const { rerender } = render(<LoginScreen {...props({ routeStatus })} />);

    const notice = screen
      .getByText(loginCopy.passwordResetComplete.title)
      .closest('[role="status"]');
    expect(notice).toHaveTextContent(loginCopy.passwordResetComplete.title);
    expect(notice).toHaveTextContent(loginCopy.passwordResetComplete.description);
    expect(notice?.closest('form')).toBeInTheDocument();

    rerender(
      <LoginScreen
        {...props({
          routeStatus,
          uiError: { status: 'invalid', message: loginCopy.invalidCredentials },
        })}
      />,
    );
    expect(screen.queryByText(loginCopy.passwordResetComplete.title)).toBeNull();
  });

  // The server's first HTML is this screen before any script listens to it: a submit then would be the browser's
  // own, which sends a GET form's fields in the address.
  it('takes no input before its script runs, and no submit can put the password in the address', () => {
    const { container, rerender } = render(<LoginScreen {...props({ preparing: true })} />);
    const form = container.querySelector('form');

    expect(form).toHaveAttribute('inert');
    expect(form).toHaveAttribute('method', 'post');
    expect(
      screen.getByRole('link', { name: loginCopy.findPassword }).closest('[inert]'),
    ).toBeNull();

    rerender(<LoginScreen {...props()} />);
    expect(form).not.toHaveAttribute('inert');
    expect(form).toHaveAttribute('method', 'post');
  });

  // The fields and the button are off while the login runs, so the focus would be lost with them.
  it.each([
    ['a failed login', { status: 'invalid', message: loginCopy.invalidCredentials }],
    ['a network limit', { status: 'throttled', message: loginCopy.throttled }],
    ['a capacity wait', { status: 'capacity', message: loginCopy.capacity }],
  ] as const)('moves the focus to the result of %s', (_name, uiError) => {
    const { rerender } = render(<LoginScreen {...props({ submitting: true })} />);

    rerender(<LoginScreen {...props({ uiError })} />);

    expect(screen.getByRole('alert')).toHaveFocus();
  });

  it('gives the focus to the button when a wait ends and its message leaves', () => {
    const { rerender } = render(
      <LoginScreen
        {...props({
          uiError: { status: 'throttled', message: loginCopy.throttled, retryAfterSeconds: 1 },
          waiting: true,
          waitSeconds: 1,
        })}
      />,
    );
    expect(screen.getByRole('alert')).toHaveFocus();

    rerender(<LoginScreen {...props()} />);

    expect(submitButton()).toHaveFocus();
  });

  it('leaves the focus in a field when an edit there clears the result', () => {
    const { rerender } = render(
      <LoginScreen
        {...props({ uiError: { status: 'invalid', message: loginCopy.invalidCredentials } })}
      />,
    );
    passwordField().focus();

    rerender(<LoginScreen {...props()} />);

    expect(passwordField()).toHaveFocus();
  });

  it('holds the form while the login goes through and says so to a screen reader', () => {
    render(<LoginScreen {...props({ redirecting: true })} />);

    expect(emailField()).toBeDisabled();
    expect(passwordField()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    expect(emailField().closest('form')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(loginCopy.redirecting)).toHaveAttribute('role', 'status');
  });

  it('leads someone who cannot log in to the help center', () => {
    render(<LoginScreen {...props()} />);
    expect(screen.getByRole('link', { name: loginCopy.helpCenter })).toHaveAttribute(
      'href',
      '/support',
    );
  });

  it('links to password reset, signup, the home page and the legal documents, in the given palette', () => {
    const { container } = render(<LoginScreen {...props({ palette: 'light' })} />);

    expect(screen.getByRole('link', { name: loginCopy.findEmail })).toHaveAttribute(
      'href',
      '/find-email',
    );
    expect(screen.getByRole('link', { name: loginCopy.findPassword })).toHaveAttribute(
      'href',
      '/password-reset',
    );
    expect(screen.getByRole('link', { name: loginCopy.signup })).toHaveAttribute('href', '/signup');
    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
    expect(screen.getByRole('navigation', { name: legalLinkCopy.name })).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-palette', 'light');
    expect(container.querySelector('aside')).toHaveAttribute('data-palette', 'dark');
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });
});
