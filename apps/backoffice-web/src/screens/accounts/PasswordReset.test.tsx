import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountList, OWNER_ID, passwordResetIssued } from '@/ui/__stories__/fixtures';
import { AccountsScreen } from './AccountsScreen';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const fetchMock = vi.fn<typeof fetch>();
const target = accountList.accounts[1]!;
const ISSUE_FOR_TARGET = new RegExp(`^비밀번호 재설정 code 발급\\s*${target.displayName}$`, 'u');

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function renderScreen(canResetPassword: boolean) {
  render(
    <AccountsScreen
      data={accountList}
      selfAccountId={OWNER_ID}
      canDeactivate
      canResetPassword={canResetPassword}
    />,
  );
}

describe('password reset code on 운영자 계정 (OA-R13)', () => {
  it('offers the code for the other active accounts only, and only with the permission', () => {
    renderScreen(true);
    const names = screen
      .getAllByRole('button', { name: /^비밀번호 재설정 code 발급/u })
      .map((button) => button.textContent);
    // Not for the own account or a deactivated one.
    expect(names).toEqual(
      accountList.accounts
        .filter((account) => account.status === 'ACTIVE' && account.id !== OWNER_ID)
        .map((account) => `비밀번호 재설정 code 발급 ${account.displayName}`),
    );
  });

  it('offers no code without the permission', () => {
    renderScreen(false);
    expect(screen.queryByRole('button', { name: /재설정 code/u })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^비활성화/u }).length).toBeGreaterThan(0);
  });

  it('shows the code once with the account it is for', async () => {
    fetchMock.mockResolvedValue(Response.json(passwordResetIssued));
    renderScreen(true);
    await userEvent.click(screen.getByRole('button', { name: ISSUE_FOR_TARGET }));
    expect(await screen.findByTestId('password-reset-code')).toHaveTextContent(
      passwordResetIssued.code,
    );
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/accounts/${target.id}/password-reset`);
    expect(screen.getByRole('status')).toHaveTextContent(
      `${target.displayName} 계정의 비밀번호 재설정 code`,
    );
  });

  it('shows the failure and no code when the API refuses', async () => {
    fetchMock.mockResolvedValue(Response.json({ error: { code: 'conflict' } }, { status: 409 }));
    renderScreen(true);
    await userEvent.click(screen.getByRole('button', { name: ISSUE_FOR_TARGET }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('password-reset-code')).toBeNull();
  });
});
