import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi, authApi } from '@/auth/api';
import { leaveFor, useAuthSession } from '@/auth/hooks';
import { passwordChangeCopy } from '@/screens/account/password';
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
  accountApi: { changePassword: vi.fn() },
}));

const mockSession = vi.mocked(useAuthSession);
const mockChange = vi.mocked(accountApi.changePassword);
const mockLogout = vi.mocked(authApi.logout);
const mockLeave = vi.mocked(leaveFor);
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
    code: status === 'unavailable' ? 'AUTH_SESSION_UNAVAILABLE' : undefined,
    reconsentRequired,
    retry: vi.fn(),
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
    expect(
      screen.getByText(passwordChangeCopy.changed.title).closest('[tabindex="-1"]'),
    ).toHaveFocus();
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

  it('says a wrong current password at that field, and nothing else happens (VP-17)', async () => {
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

  it('asks to log in again right above the button when the session behind the change no longer counts (VP-20)', async () => {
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

  it('logs out and opens the reset for a member who does not know the current password (VP-30)', async () => {
    mockLogout.mockResolvedValue({ success: true });
    render(<AccountPasswordPageClient />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.forgot.action }));
    });

    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockLogout.mock.invocationCallOrder[0]!,
    );
    expect(mockLeave).toHaveBeenCalledWith('/password-reset');
  });

  it('stays and says so when that logout fails', async () => {
    mockLogout.mockResolvedValue({ success: false });
    render(<AccountPasswordPageClient />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: passwordChangeCopy.forgot.action }));
    });

    expect(mockLeave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(passwordChangeCopy.forgot.failed);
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
