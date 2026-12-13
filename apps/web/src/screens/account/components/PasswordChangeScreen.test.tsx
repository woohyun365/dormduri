import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { accountMenuCopy } from '../model/accountCopy';
import { passwordChangeCopy } from '../model/passwordChangeCopy';
import { PasswordChangeScreen, type PasswordChangeScreenProps } from './PasswordChangeScreen';

const typed = {
  currentPassword: 'current-1',
  password: 'new-password-2',
  passwordConfirm: 'new-password-2',
};

function renderScreen(props: Partial<PasswordChangeScreenProps> = {}) {
  const handlers = { onChange: vi.fn(), onSubmit: vi.fn(), onForgot: vi.fn() };
  render(
    <PasswordChangeScreen
      email="student@kangwon.ac.kr"
      values={typed}
      errors={{}}
      result={null}
      submit="idle"
      reauthenticate={null}
      forgot="idle"
      focus={null}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

const submitButton = () => screen.getByRole('button', { name: passwordChangeCopy.submit });

// The password change (VP-17·VP-18·VP-20·VP-30).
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

  it('says a wrong current password at that field (VP-17)', () => {
    renderScreen({ errors: { currentPassword: passwordChangeCopy.currentInvalid } });

    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveAccessibleDescription(
      passwordChangeCopy.currentInvalid,
    );
    expect(submitButton()).not.toHaveAttribute('aria-disabled');
  });

  it('puts 다시 로그인한 뒤 시도해주세요 right above the button, which becomes the way to log in (VP-20)', () => {
    renderScreen({ reauthenticate: { loginHref: '/login?next=%2Faccount%2Fpassword' } });

    const message = screen.getByRole('alert');
    const login = screen.getByRole('link', { name: passwordChangeCopy.login });
    expect(message).toHaveTextContent(passwordChangeCopy.reauthenticate);
    expect(login).toHaveAttribute('href', '/login?next=%2Faccount%2Fpassword');
    expect(login).toHaveAccessibleDescription(passwordChangeCopy.reauthenticate);
    expect(message.compareDocumentPosition(login) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: passwordChangeCopy.submit })).toBeNull();
  });

  it('offers the reset after logging out to a member who does not know the current password, in every state (VP-30)', () => {
    for (const state of [
      {},
      { reauthenticate: { loginHref: '/login' } },
      { submit: 'changed' as const },
    ]) {
      const { onForgot } = renderScreen(state);
      fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.forgot.action }));
      expect(onForgot).toHaveBeenCalledTimes(1);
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

  it('takes no second press of the reset way while logging out, and says a failed logout', () => {
    const { onForgot } = renderScreen({ forgot: 'pending' });
    fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.forgot.action }));
    expect(onForgot).not.toHaveBeenCalled();
    cleanup();

    renderScreen({ forgot: 'failed' });
    expect(screen.getByRole('alert')).toHaveTextContent(passwordChangeCopy.forgot.failed);
  });
});
