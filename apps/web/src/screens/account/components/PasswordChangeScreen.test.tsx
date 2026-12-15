import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { accountMenuCopy } from '../model/accountCopy';
import { passwordChangeCopy } from '../model/passwordChangeCopy';
import { PasswordChangeScreen, type PasswordChangeScreenProps } from './PasswordChangeScreen';

const typed = {
  currentPassword: 'current-1',
  password: 'new-password-2',
  passwordConfirm: 'new-password-2',
};

const MASKED = 'st****@kangwon.ac.kr';
const codeAsked: EmailCodeState = {
  ...initialEmailCodeState,
  phase: 'code',
  requestedEmail: MASKED,
  codeSecondsLeft: 540,
  requestWaitSeconds: 24,
};
const emailStep = (
  patch: Partial<PasswordChangeScreenProps['emailStep']> = {},
): PasswordChangeScreenProps['emailStep'] => ({
  address: MASKED,
  code: initialEmailCodeState,
  verified: false,
  restarted: false,
  ...patch,
});

function renderScreen(props: Partial<PasswordChangeScreenProps> = {}) {
  const handlers = {
    onChange: vi.fn(),
    onSubmit: vi.fn(),
    onUseEmail: vi.fn(),
    onUseCurrent: vi.fn(),
    onRequestCode: vi.fn(),
    onVerifyCode: vi.fn(),
    onCodeChange: vi.fn(),
  };
  render(
    <PasswordChangeScreen
      email="student@kangwon.ac.kr"
      mode="current"
      emailStep={emailStep()}
      values={typed}
      errors={{}}
      result={null}
      submit="idle"
      reauthenticate={null}
      focus={null}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const submitButton = () => screen.getByRole('button', { name: passwordChangeCopy.submit });

// The password change.
describe('PasswordChangeScreen', () => {
  it('takes the current password and the new one twice, in the account frame with its menu', () => {
    const { onSubmit } = renderScreen();

    expect(
      screen.getByRole('heading', { level: 1, name: passwordChangeCopy.title }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveAttribute(
      'autocomplete',
      'current-password',
    );
    expect(screen.getByLabelText(passwordChangeCopy.label)).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(screen.getByLabelText(passwordChangeCopy.confirmLabel)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: accountMenuCopy.name })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: accountMenuCopy.password })).toHaveAttribute(
      'aria-current',
      'page',
    );
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('says a wrong current password at that field', () => {
    renderScreen({ errors: { currentPassword: passwordChangeCopy.currentInvalid } });

    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveAccessibleDescription(
      passwordChangeCopy.currentInvalid,
    );
    expect(submitButton()).not.toHaveAttribute('aria-disabled');
  });

  it('puts the line to log in again right above the button, which becomes the way to log in', () => {
    renderScreen({ reauthenticate: { loginHref: '/login?next=%2Faccount%2Fpassword' } });

    const message = screen.getByRole('alert');
    const login = screen.getByRole('link', { name: passwordChangeCopy.login });
    expect(message).toHaveTextContent(passwordChangeCopy.reauthenticate);
    expect(login).toHaveAttribute('href', '/login?next=%2Faccount%2Fpassword');
    expect(login).toHaveAccessibleDescription(passwordChangeCopy.reauthenticate);
    expect(message.compareDocumentPosition(login) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: passwordChangeCopy.submit })).toBeNull();
  });

  it('offers the email-code change to a member who does not know the current password, in every state', () => {
    for (const state of [
      {},
      { reauthenticate: { loginHref: '/login' } },
      { submit: 'changed' as const },
    ]) {
      const { onUseEmail } = renderScreen(state);
      fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.forgot.action }));
      expect(onUseEmail).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('says the change and that the other devices log in again', () => {
    renderScreen({
      submit: 'changed',
      values: { currentPassword: '', password: '', passwordConfirm: '' },
    });

    expect(screen.getByText(passwordChangeCopy.changed.title)).toBeInTheDocument();
    expect(screen.getByText(passwordChangeCopy.changed.detail)).toBeInTheDocument();
  });

  it('holds the button while the change runs and says the wait of too many changes on it', () => {
    const { onSubmit } = renderScreen({ submit: 'pending' });
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(submitButton());
    expect(onSubmit).not.toHaveBeenCalled();
    cleanup();

    renderScreen({ result: { kind: 'throttled', waitSeconds: 65 } });
    expect(screen.getByRole('button', { name: /비밀번호 변경 제한 중/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('takes no switch of the way while a change runs', () => {
    const { onUseEmail } = renderScreen({ submit: 'pending' });
    fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.forgot.action }));
    expect(onUseEmail).not.toHaveBeenCalled();
  });
});

// The email-code change (VP-30): the account's address partly hidden, the shared code step, then the new password.
describe('PasswordChangeScreen by email code', () => {
  it('shows the account address partly hidden as a value and asks for the code, with no current password', () => {
    const { onRequestCode, onUseCurrent } = renderScreen({ mode: 'email' });

    expect(screen.getByText(passwordChangeCopy.email.description)).toBeInTheDocument();
    expect(screen.getByText(MASKED)).toBeInTheDocument();
    expect(screen.queryByText('student@kangwon.ac.kr')).toBeNull();
    expect(screen.queryByLabelText(passwordChangeCopy.currentLabel)).toBeNull();
    expect(screen.queryByLabelText(passwordChangeCopy.label)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: emailCodeCopy.request }));
    expect(onRequestCode).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.email.back.action }));
    expect(onUseCurrent).toHaveBeenCalledTimes(1);
  });

  it('holds the request while the address waits and says why', () => {
    const { onRequestCode } = renderScreen({
      mode: 'email',
      emailStep: emailStep({
        code: { ...initialEmailCodeState, requestWaitSeconds: 24, notice: 'request-wait' },
      }),
    });

    const request = screen.getByRole('button', { name: new RegExp(`^${emailCodeCopy.request}`) });
    expect(request).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(request);
    expect(onRequestCode).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(emailCodeCopy.notice['request-wait'].title);
  });

  it('takes the code once it was asked for, with the resend beside it', () => {
    const { onVerifyCode, onCodeChange } = renderScreen({
      mode: 'email',
      emailStep: emailStep({ code: codeAsked }),
    });

    expect(screen.getByText(MASKED)).toBeInTheDocument();
    const field = screen.getByLabelText(emailCodeCopy.codeLabel);
    expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    fireEvent.change(field, { target: { value: '123456' } });
    expect(onCodeChange).toHaveBeenCalledWith('123456');
    expect(
      screen.getByRole('button', { name: new RegExp(`^${emailCodeCopy.resend}`) }),
    ).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: emailCodeCopy.verify }));
    expect(onVerifyCode).toHaveBeenCalledTimes(1);
  });

  it('says a proof that was gone when the new password was sent, above a new request', () => {
    renderScreen({ mode: 'email', emailStep: emailStep({ restarted: true }) });

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(passwordChangeCopy.email.restarted.title);
    expect(alert).toHaveTextContent(passwordChangeCopy.email.restarted.detail);
    expect(screen.getByRole('button', { name: emailCodeCopy.request })).toBeInTheDocument();
  });

  it('takes the new password twice once the code checked, the address marked verified', () => {
    const { onSubmit } = renderScreen({
      mode: 'email',
      emailStep: emailStep({ code: codeAsked, verified: true }),
    });

    expect(screen.getByText(passwordChangeCopy.email.verifiedBadge)).toBeInTheDocument();
    expect(screen.queryByLabelText(passwordChangeCopy.currentLabel)).toBeNull();
    expect(screen.queryByLabelText(emailCodeCopy.codeLabel)).toBeNull();
    expect(screen.getByLabelText(passwordChangeCopy.label)).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    fireEvent.click(submitButton());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('makes the way on the login when the session ends during the code step', () => {
    renderScreen({
      mode: 'email',
      emailStep: emailStep({ code: codeAsked }),
      reauthenticate: { loginHref: '/login?next=%2Faccount%2Fpassword' },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(passwordChangeCopy.reauthenticate);
    expect(screen.getByRole('link', { name: passwordChangeCopy.login })).toHaveAttribute(
      'href',
      '/login?next=%2Faccount%2Fpassword',
    );
    expect(screen.queryByLabelText(emailCodeCopy.codeLabel)).toBeNull();
  });
});
