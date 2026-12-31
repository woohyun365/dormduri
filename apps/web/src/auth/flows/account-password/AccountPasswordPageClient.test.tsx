import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE } from '@repo/account-contract';
import { accountApi, authApi } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import { expectDone } from '@/done/test-support/expectDone';
import { passwordChangeResultCopy } from '@/screens/account/model/passwordChangeCopy';
import { passwordChangeCopy } from '@/screens/account/password';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import AccountPasswordPageClient from './AccountPasswordPageClient';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn(), leaveFor: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { logout: vi.fn() },
  accountApi: {
    changePassword: vi.fn(),
    sendChangePasswordCode: vi.fn(),
    verifyChangePasswordCode: vi.fn(),
    changePasswordWithEmailCode: vi.fn(),
  },
}));

const mockSession = vi.mocked(useAuthSession);
const mockChange = vi.mocked(accountApi.changePassword);
const mockLogout = vi.mocked(authApi.logout);
const mockSendCode = vi.mocked(accountApi.sendChangePasswordCode);
const mockVerifyCode = vi.mocked(accountApi.verifyChangePasswordCode);
const mockEmailChange = vi.mocked(accountApi.changePasswordWithEmailCode);
const cancel = vi.fn();

function sessionIs(
  status: ReturnType<typeof useAuthSession>['status'],
  { reconsentRequired = false } = {},
) {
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
    reconsentRequired,
    resume: vi.fn(),
    cancel,
  });
}

function fill(current: string, next: string, confirm = next) {
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.currentLabel), {
    target: { value: current },
  });
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.label), { target: { value: next } });
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.confirmLabel), {
    target: { value: confirm },
  });
}

async function send() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.submit }));
  });
}

// The password change page (/account/password).
describe('AccountPasswordPageClient', () => {
  beforeEach(() => {
    sessionIs('authenticated');
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // The answer sets the login cookie, so a running session check is cut first (the auth README's cookie rule).
  it('changes the password and says so, the fields emptied, after cutting a session check', async () => {
    mockChange.mockResolvedValue({ ok: true, data: null });
    render(<AccountPasswordPageClient />);

    fill('current-password-1', 'new-password-22');
    await send();

    expect(mockChange).toHaveBeenCalledWith('current-password-1', 'new-password-22');
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockChange.mock.invocationCallOrder[0]!,
    );
    await expectDone(passwordChangeCopy.changed.title, passwordChangeCopy.changed.detail);
    expect(screen.getByText(passwordChangeCopy.changed.detail)).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveValue('');
  });

  it('checks the fields before asking the service', async () => {
    render(<AccountPasswordPageClient />);

    fill('', 'short');
    await send();

    expect(mockChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveAccessibleDescription(
      passwordChangeCopy.currentEmpty,
    );
    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveFocus();
  });

  it('says a wrong current password at that field, and nothing else happens', async () => {
    mockChange.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'AUTH_CURRENT_PASSWORD_INVALID',
      fieldErrors: { currentPassword: '현재 비밀번호가 올바르지 않습니다.' },
    });
    render(<AccountPasswordPageClient />);

    fill('wrong-password-1', 'new-password-22');
    await send();

    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveAccessibleDescription(
      passwordChangeCopy.currentInvalid,
    );
    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveFocus();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it('asks to log in again right above the button when the session behind the change no longer counts', async () => {
    mockChange.mockResolvedValue({
      ok: false,
      status: 401,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
    });
    render(<AccountPasswordPageClient />);

    fill('current-password-1', 'new-password-22');
    await send();

    expect(screen.getByRole('alert')).toHaveTextContent(passwordChangeCopy.reauthenticate);
    expect(screen.getByRole('link', { name: passwordChangeCopy.login })).toHaveAttribute(
      'href',
      '/login?next=%2Faccount%2Fpassword',
    );
  });

  it('sends a session that waits for reconsent to the reconsent screen, coming back here', async () => {
    mockChange.mockResolvedValue({ ok: false, status: 403, code: 'AUTH_RECONSENT_REQUIRED' });
    render(<AccountPasswordPageClient />);

    fill('current-password-1', 'new-password-22');
    await send();

    expect(mockReplace).toHaveBeenCalledWith('/reconsent?next=%2Faccount%2Fpassword');
  });

  it('sends a member who is not signed in to the login and one who owes reconsent to the reconsent screen', () => {
    sessionIs('unauthenticated');
    const { unmount } = render(<AccountPasswordPageClient />);
    expect(mockReplace).toHaveBeenLastCalledWith('/login?next=%2Faccount%2Fpassword');
    unmount();

    sessionIs('authenticated', { reconsentRequired: true });
    render(<AccountPasswordPageClient />);
    expect(mockReplace).toHaveBeenLastCalledWith('/reconsent?next=%2Faccount%2Fpassword');
    expect(screen.queryByRole('heading', { name: passwordChangeCopy.title })).toBeNull();
  });
});

async function press(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
}

async function verifiedByEmail() {
  mockSendCode.mockResolvedValue({ ok: true, data: null });
  mockVerifyCode.mockResolvedValue({ ok: true, data: null });
  render(<AccountPasswordPageClient />);
  await press(passwordChangeCopy.forgot.action);
  await press(emailCodeCopy.request);
  fireEvent.change(screen.getByLabelText(emailCodeCopy.codeLabel), {
    target: { value: '123456' },
  });
  await press(emailCodeCopy.verify);
}

function fillNew(next: string) {
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.label), { target: { value: next } });
  fireEvent.change(screen.getByLabelText(passwordChangeCopy.confirmLabel), {
    target: { value: next },
  });
}

// The email-code change for a member who does not know the current password.
describe('AccountPasswordPageClient by email code', () => {
  beforeEach(() => {
    sessionIs('authenticated');
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('asks for a code to the account address shown partly hidden, focusing the request', async () => {
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);

    expect(screen.getByText('st****@kangwon.ac.kr')).toBeInTheDocument();
    expect(screen.queryByText('student@kangwon.ac.kr')).toBeNull();
    expect(screen.queryByLabelText(passwordChangeCopy.currentLabel)).toBeNull();
    expect(screen.getByRole('button', { name: emailCodeCopy.request })).toHaveFocus();
  });

  it('changes the password after the code checks, with the same result as the current password', async () => {
    mockEmailChange.mockResolvedValue({ ok: true, data: null });
    await verifiedByEmail();

    expect(mockSendCode).toHaveBeenCalledTimes(1);
    expect(mockVerifyCode).toHaveBeenCalledWith('123456');
    expect(screen.getByLabelText(passwordChangeCopy.label)).toHaveFocus();
    expect(screen.getByText(passwordChangeCopy.email.verifiedBadge)).toBeInTheDocument();

    fillNew('new-password-22');
    await press(passwordChangeCopy.submit);

    expect(mockEmailChange).toHaveBeenCalledWith('new-password-22');
    expect(mockChange).not.toHaveBeenCalled();
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockEmailChange.mock.invocationCallOrder[0]!,
    );
    await expectDone(passwordChangeCopy.changed.title, passwordChangeCopy.changed.detail);
    expect(screen.getByText(passwordChangeCopy.changed.detail)).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveValue('');
  });

  it('starts again at the code when the proof is gone by the time the new password is sent', async () => {
    mockEmailChange.mockResolvedValue({
      ok: false,
      status: 200,
      code: AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
    });
    await verifiedByEmail();
    fillNew('new-password-22');
    await press(passwordChangeCopy.submit);

    expect(document.activeElement).toHaveTextContent(passwordChangeCopy.email.restarted.title);
    expect(screen.queryByLabelText(passwordChangeCopy.label)).toBeNull();
    expect(
      screen.getByRole('button', { name: new RegExp(`^${emailCodeCopy.request}`) }),
    ).toBeInTheDocument();
  });

  it('says a wrong code at the code field', async () => {
    mockSendCode.mockResolvedValueOnce({ ok: true, data: null });
    mockVerifyCode.mockResolvedValue({
      ok: false,
      status: 200,
      code: 'AUTH_VERIFICATION_CODE_INVALID',
    });
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);
    await press(emailCodeCopy.request);
    fireEvent.change(screen.getByLabelText(emailCodeCopy.codeLabel), {
      target: { value: '000000' },
    });
    await press(emailCodeCopy.verify);

    expect(screen.getByLabelText(emailCodeCopy.codeLabel)).toHaveAccessibleDescription(
      expect.stringContaining(emailCodeCopy.codeInvalid),
    );
    expect(screen.queryByLabelText(passwordChangeCopy.label)).toBeNull();
  });

  it('holds the request for the wait the service asks for', async () => {
    mockSendCode.mockResolvedValue({ ok: false, status: 429, retryAfterSeconds: 24 });
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);
    await press(emailCodeCopy.request);

    expect(screen.getByRole('alert')).toHaveTextContent(emailCodeCopy.notice['request-wait'].title);
    expect(
      screen.getByRole('button', { name: new RegExp(`^${emailCodeCopy.request}`) }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('asks to log in again when the session ended during the code step', async () => {
    mockSendCode.mockResolvedValue({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);
    await press(emailCodeCopy.request);

    expect(document.activeElement).toHaveTextContent(passwordChangeCopy.reauthenticate);
    expect(screen.getByRole('link', { name: passwordChangeCopy.login })).toHaveAttribute(
      'href',
      '/login?next=%2Faccount%2Fpassword',
    );
  });

  it('says a delay of the change by email code as it says one of the current password', async () => {
    mockEmailChange.mockResolvedValue({
      ok: false,
      status: 503,
      code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
      retryAfterSeconds: 2,
    });
    await verifiedByEmail();
    fillNew('new-password-22');
    await press(passwordChangeCopy.submit);

    expect(document.activeElement).toHaveTextContent(passwordChangeResultCopy.capacity.title);
    expect(screen.getByLabelText(passwordChangeCopy.label)).toBeInTheDocument();
  });

  it('asks to log in again when the service says the session no longer counts for the code', async () => {
    mockSendCode.mockResolvedValue({
      ok: false,
      status: 200,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
    });
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);
    await press(emailCodeCopy.request);

    expect(document.activeElement).toHaveTextContent(passwordChangeCopy.reauthenticate);
  });

  it('sends a member who owes reconsent during the code step to the reconsent screen', async () => {
    mockSendCode.mockResolvedValue({ ok: true, data: null });
    mockVerifyCode.mockResolvedValue({ ok: false, status: 403, code: 'AUTH_RECONSENT_REQUIRED' });
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);
    await press(emailCodeCopy.request);
    fireEvent.change(screen.getByLabelText(emailCodeCopy.codeLabel), {
      target: { value: '123456' },
    });
    await press(emailCodeCopy.verify);

    expect(mockReplace).toHaveBeenCalledWith('/reconsent?next=%2Faccount%2Fpassword');
  });

  it('goes back to the current password, dropping what the code step had', async () => {
    mockSendCode.mockResolvedValue({ ok: true, data: null });
    render(<AccountPasswordPageClient />);
    await press(passwordChangeCopy.forgot.action);
    await press(emailCodeCopy.request);
    await press(passwordChangeCopy.email.back.action);

    expect(screen.getByLabelText(passwordChangeCopy.currentLabel)).toHaveFocus();
    await press(passwordChangeCopy.forgot.action);
    expect(screen.queryByLabelText(emailCodeCopy.codeLabel)).toBeNull();
    expect(screen.getByRole('button', { name: /^인증 코드 받기/ })).toBeInTheDocument();
  });
});
