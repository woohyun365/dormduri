import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '@/auth/api';
import { leaveForLanding, useAuthSession } from '@/auth/hooks';
import { deleteCopy } from '@/screens/account/delete';
import AccountDeletePageClient from './AccountDeletePageClient';

const mockReplace = vi.fn();

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screen after leaving draws its picture from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn(), leaveForLanding: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  accountApi: { deleteAccount: vi.fn() },
}));

const mockSession = vi.mocked(useAuthSession);
const mockDelete = vi.mocked(accountApi.deleteAccount);
const mockLeave = vi.mocked(leaveForLanding);
const cancel = vi.fn();

function sessionIs({ reconsentRequired = false } = {}) {
  mockSession.mockReturnValue({
    user: null,
    status: 'authenticated',
    isLoading: false,
    code: undefined,
    reconsentRequired,
    retry: vi.fn(),
    cancel,
  });
}

async function leaveWith(password: string) {
  fireEvent.change(screen.getByLabelText(deleteCopy.passwordLabel), {
    target: { value: password },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: deleteCopy.submit }));
  });
}

// Leaving the service (/account/delete).
describe('AccountDeletePageClient', () => {
  beforeEach(() => {
    sessionIs();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('leaves with the password, cutting a session check first, and says it is done', async () => {
    mockDelete.mockResolvedValue({
      ok: true,
      data: { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-13T00:00:00.000Z' },
    });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    expect(mockDelete).toHaveBeenCalledWith('sample-password');
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockDelete.mock.invocationCallOrder[0]!,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: deleteCopy.done.title }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: deleteCopy.done.home }));
    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('asks for the password before asking the service', async () => {
    render(<AccountDeletePageClient />);

    await leaveWith('');

    expect(mockDelete).not.toHaveBeenCalled();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveFocus();
  });

  it('says a wrong password at the field', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH',
    });
    render(<AccountDeletePageClient />);

    await leaveWith('wrong-password');

    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveAccessibleDescription(
      expect.stringContaining(deleteCopy.wrongPassword),
    );
  });

  it('shows the season box and turns the field and the button off when the service answers 409', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION',
    });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    expect(screen.getByRole('alert')).toHaveTextContent(deleteCopy.seasonBlocked.title);
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeDisabled();
    expect(screen.getByRole('button', { name: deleteCopy.submit })).toBeDisabled();
  });

  it('says an operator check account cannot leave, keeping the field and the button on (403)', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 403,
      code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED',
    });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(deleteCopy.synthetic.title);
    expect(box).toHaveFocus();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeEnabled();
    expect(screen.getByRole('button', { name: deleteCopy.submit })).toBeEnabled();

    fireEvent.change(screen.getByLabelText(deleteCopy.passwordLabel), {
      target: { value: 'another-password' },
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says it is done when an earlier request already removed the account', async () => {
    mockDelete.mockResolvedValue({ ok: false, status: 409, code: 'ACCOUNT_ALREADY_DELETED' });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    expect(
      screen.getByRole('heading', { level: 1, name: deleteCopy.done.title }),
    ).toBeInTheDocument();
  });

  it('stays open to a member who owes reconsent (AU-R156)', () => {
    sessionIs({ reconsentRequired: true });
    render(<AccountDeletePageClient />);

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: deleteCopy.title })).toBeInTheDocument();
  });
});
