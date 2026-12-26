import type { AccountRestriction } from '@repo/account-contract';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { stubBff } from '@/settings/test-support/memberPage';
import RestrictedPageClient from './RestrictedPageClient';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
const leaveFor = vi.hoisted(() => vi.fn());
vi.mock('@/auth/hooks/leavePage', () => ({ leaveForLanding: vi.fn(), leaveFor }));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

type Session = ReturnType<typeof useAuthSession>;
const sessionIs = (
  status: Session['status'],
  restriction?: AccountRestriction,
  reconsentRequired = false,
) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    reconsentRequired,
    ...(restriction ? { restriction } : {}),
    retry: vi.fn(),
    cancel: vi.fn(),
  } as unknown as Session);

// Proxy draws the restriction's page at the inbox's address for a request with the restricted mark (AU-R164,
// src/proxy.ts). The mark only picked the frame: the check says whether the member goes on to the restriction's own
// address or gets the inbox they asked for.
describe('the restriction drawn at the address of the inbox', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    leaveFor.mockReset();
    window.history.replaceState({}, '', '/notifications');
  });
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    vi.unstubAllGlobals();
  });

  it('stands in the restricted frame at once, reads nothing and goes nowhere before the check answers', () => {
    sessionIs('loading');
    const calls = stubBff({});
    render(<RestrictedPageClient />);
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /알림/ })).toBeNull();
    expect(calls).toEqual([]);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it('moves to its own address once the check says the account is suspended', async () => {
    sessionIs('authenticated', { status: 'SUSPENDED', suspendedUntil: null });
    stubBff({});
    render(<RestrictedPageClient />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/restricted'));
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it('opens the inbox once the check says the account is not suspended', async () => {
    sessionIs('authenticated');
    const calls = stubBff({});
    render(<RestrictedPageClient />);
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith('/notifications'));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('comes back to the inbox after the login when the check says the login ended', async () => {
    sessionIs('unauthenticated');
    const calls = stubBff({});
    render(<RestrictedPageClient />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Fnotifications'),
    );
    expect(leaveFor).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('comes back to the inbox after the login when the check is asked again and says so', async () => {
    sessionIs('unavailable');
    const { rerender } = render(<RestrictedPageClient />);
    sessionIs('loading');
    rerender(<RestrictedPageClient />);
    sessionIs('unauthenticated');
    rerender(<RestrictedPageClient />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Fnotifications'),
    );
  });

  it('names the inbox to the reconsent, never its own address', async () => {
    sessionIs('authenticated', undefined, true);
    render(<RestrictedPageClient />);
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith('/notifications'));
    expect(mockReplace.mock.calls).toEqual([['/reconsent?next=%2Fnotifications']]);
  });

  it('offers the check again when it could not answer', () => {
    sessionIs('unavailable');
    render(<RestrictedPageClient />);
    expect(screen.getByRole('button', { name: /다시 확인/ })).toBeVisible();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(leaveFor).not.toHaveBeenCalled();
  });
});
