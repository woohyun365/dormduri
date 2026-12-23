import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/auth/api';
import { leaveForLanding, useAuthSession } from '@/auth/hooks';
import type { NotificationFeed } from '@/notifications/feed/notificationFeed';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
import { arrivalCopy } from '@/screens/account';
import { sessionRecoveryCopy } from '@/screens/auth/session-recovery';
import AccountArrivalPageClient from './AccountArrivalPageClient';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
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
  return { ...actual, useAuthSession: vi.fn(), leaveForLanding: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { logout: vi.fn() },
}));

const mockSession = vi.mocked(useAuthSession);
const mockLogout = vi.mocked(authApi.logout);
const mockLeave = vi.mocked(leaveForLanding);
const retry = vi.fn();
const cancel = vi.fn();

type SessionStatus = ReturnType<typeof useAuthSession>['status'];

function sessionIs(status: SessionStatus, { reconsentRequired = false } = {}) {
  mockSession.mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    code: status === 'unavailable' ? 'AUTH_SESSION_UNAVAILABLE' : undefined,
    reconsentRequired,
    retry,
    cancel,
  });
}

const logoutButton = () => screen.getByRole('button', { name: arrivalCopy.logout });

// The arrival page (/account) and its part of an unconfirmed login state: the recovery screen there checks the
// session again and never logs out.
describe('AccountArrivalPageClient', () => {
  beforeEach(() => {
    sessionIs('authenticated');
    mockLogout.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the arrival screen to a signed-in member', () => {
    render(<AccountArrivalPageClient />);

    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('shows the unread notifications on the bell once the session check said signed in', async () => {
    const follow = vi.fn(() => () => undefined);
    const feed = {
      follow,
      unreadCount: () => 3,
      onUnreadCount: () => () => undefined,
    } as unknown as NotificationFeed;
    const load = () => Promise.resolve(feed);
    const page = () => (
      <NotificationFeedContext value={load}>
        <AccountArrivalPageClient />
      </NotificationFeedContext>
    );
    sessionIs('loading');
    const { rerender } = render(page());
    await act(async () => undefined);
    expect(follow).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: '알림' })).toBeInTheDocument();

    sessionIs('authenticated');
    rerender(page());
    expect(await screen.findByRole('link', { name: '알림, 안 읽은 알림 3개' })).toHaveAttribute(
      'href',
      '/notifications',
    );
  });

  it('sends a member who is not signed in to the login screen that comes back here', () => {
    sessionIs('unauthenticated');
    const { container } = render(<AccountArrivalPageClient />);

    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Faccount');
    expect(container).toBeEmptyDOMElement();
  });

  // AU-R156: a session waiting for reconsent reaches the reconsent screen, which comes back to the arrival screen.
  it('sends a member who owes reconsent to the reconsent screen', () => {
    sessionIs('authenticated', { reconsentRequired: true });
    const { container } = render(<AccountArrivalPageClient />);

    expect(mockReplace).toHaveBeenCalledWith('/reconsent');
    expect(container).toBeEmptyDOMElement();
  });

  it('an unconfirmed session shows the recovery screen, whose 다시 확인 checks again without logging out', () => {
    sessionIs('unavailable');
    render(<AccountArrivalPageClient />);

    expect(
      screen.getByRole('heading', { level: 1, name: sessionRecoveryCopy.title }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: arrivalCopy.logout })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: sessionRecoveryCopy.retry }));

    expect(retry).toHaveBeenCalledTimes(1);
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it('keeps the recovery screen while the session is checked again', () => {
    sessionIs('unavailable');
    const { rerender } = render(<AccountArrivalPageClient />);

    sessionIs('loading');
    rerender(<AccountArrivalPageClient />);

    expect(
      screen.getByRole('heading', { level: 1, name: sessionRecoveryCopy.title }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: arrivalCopy.title })).toBeNull();
  });

  it('shows the check running after 다시 확인 and says so when it fails again', () => {
    sessionIs('unavailable');
    const { rerender } = render(<AccountArrivalPageClient />);
    expect(screen.queryByText(sessionRecoveryCopy.failedAgain)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: sessionRecoveryCopy.retry }));
    sessionIs('loading');
    rerender(<AccountArrivalPageClient />);
    expect(screen.getByRole('button', { name: sessionRecoveryCopy.checking })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    sessionIs('unavailable');
    rerender(<AccountArrivalPageClient />);
    expect(screen.getByRole('alert')).toHaveTextContent(sessionRecoveryCopy.failedAgain);
    expect(screen.getByRole('button', { name: sessionRecoveryCopy.retry })).toBeInTheDocument();
  });

  // A late answer of the check can set the auth cookies again after the logout cleared them.
  it('cuts a session check still running before it logs out', async () => {
    sessionIs('loading');
    render(<AccountArrivalPageClient />);

    await act(async () => {
      fireEvent.click(logoutButton());
    });

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockLogout.mock.invocationCallOrder[0]!,
    );
  });

  it('logs out through the auth client and leaves for the landing page', async () => {
    render(<AccountArrivalPageClient />);

    await act(async () => {
      fireEvent.click(logoutButton());
    });

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('holds the button while logging out', async () => {
    let finish: () => void = () => undefined;
    mockLogout.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ success: true });
      }),
    );
    render(<AccountArrivalPageClient />);

    await act(async () => {
      fireEvent.click(logoutButton());
    });
    expect(logoutButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(arrivalCopy.loggingOut)).toHaveAttribute('role', 'status');
    fireEvent.click(logoutButton());
    expect(mockLogout).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish();
    });
    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['could not reach the service', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['was refused by the service', () => Promise.resolve({ success: false })],
  ])(
    'says so when the logout %s, stays and keeps the button for another try',
    async (_name, answer) => {
      mockLogout.mockImplementationOnce(answer);
      render(<AccountArrivalPageClient />);

      await act(async () => {
        fireEvent.click(logoutButton());
      });

      expect(screen.getByRole('alert')).toHaveTextContent(arrivalCopy.logoutFailed);
      expect(logoutButton()).not.toHaveAttribute('aria-disabled');
      expect(mockLeave).not.toHaveBeenCalled();
    },
  );
});
