import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import type { NotificationFeed } from '@/notifications/feed/notificationFeed';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
import { deleteCopy } from '@/screens/account/delete';
import AccountDeletePageClient from '../account-delete/AccountDeletePageClient';
import AccountDevicesPageClient from '../account-devices/AccountDevicesPageClient';
import AccountPasswordPageClient from '../account-password/AccountPasswordPageClient';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/image', () => ({ getImageProps: () => ({ props: { src: '/x.png', alt: '' } }) }));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));
vi.mock('@/auth/api', () => ({
  accountApi: {
    deleteAccount: vi.fn(),
    readDeletionForm: vi.fn(() => Promise.resolve({ ok: true, data: { takesNote: false } })),
    listSessions: vi.fn(() => Promise.resolve({ ok: true, data: [] })),
  },
}));

const leave = vi.fn();
const follow = vi.fn(() => leave);
const feed = {
  follow,
  unreadCount: () => 3,
  onUnreadCount: () => () => undefined,
} as unknown as NotificationFeed;
const load = () => Promise.resolve(feed);

async function open(page: ReactElement, { reconsentRequired = false } = {}) {
  vi.mocked(useAuthSession).mockReturnValue({
    user: null,
    status: 'authenticated',
    isLoading: false,
    reconsentRequired,
    resume: vi.fn(),
    cancel: vi.fn(),
  });
  render(<NotificationFeedContext value={load}>{page}</NotificationFeedContext>);
  await act(async () => undefined);
}

// The account pages keep the bar of every other signed-in page (fe.ds.member-bar, #1563).
describe('the bar of the account pages', () => {
  // The question before leaving gives its history entry back after it closes (useBackDismiss): each case waits for it.
  afterEach(async () => {
    cleanup();
    await waitFor(() => expect(history.state ?? {}).not.toHaveProperty('dormduriWindow'));
    await waitFor(() => expect(history.scrollRestoration).not.toBe('manual'));
    vi.clearAllMocks();
  });

  it.each([
    ['devices', <AccountDevicesPageClient key="devices" />],
    ['password', <AccountPasswordPageClient key="password" />],
    ['delete', <AccountDeletePageClient key="delete" />],
  ])('shows the unread count and the links on the %s page', async (_name, page) => {
    await open(page);

    const header = screen.getByRole('banner');
    expect([...header.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
      '/account',
      '/notifications',
      '/support',
      '/me',
      '/settings',
    ]);
    expect(screen.getByRole('link', { name: '알림, 안 읽은 알림 3개' })).toBeInTheDocument();
  });

  it('follows no count for a member who owes reconsent', async () => {
    await open(<AccountDeletePageClient />, { reconsentRequired: true });

    expect(follow).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: '알림' })).toBeInTheDocument();
  });

  it('stops following the count once the account is gone', async () => {
    vi.mocked(accountApi.deleteAccount).mockResolvedValue({
      ok: true,
      data: { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-26T00:00:00.000Z' },
    });
    await open(<AccountDeletePageClient />);
    expect(follow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('checkbox', { name: deleteCopy.agree }));
    fireEvent.change(screen.getByLabelText(deleteCopy.passwordLabel), {
      target: { value: 'sample-password' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: deleteCopy.submit }));
    });
    const question = screen.getByRole('alertdialog', { name: deleteCopy.confirm.title });
    await act(async () => {
      fireEvent.click(within(question).getByRole('button', { name: deleteCopy.confirm.submit }));
    });

    expect(leave).toHaveBeenCalledTimes(1);
  });
});
