import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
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
  return { ...actual, useAuthSession: vi.fn() };
});

const mockSession = vi.mocked(useAuthSession);
const retry = vi.fn();

type SessionStatus = ReturnType<typeof useAuthSession>['status'];

function sessionIs(status: SessionStatus, { reconsentRequired = false } = {}) {
  mockSession.mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    code: status === 'unavailable' ? 'AUTH_SESSION_UNAVAILABLE' : undefined,
    reconsentRequired,
    retry,
    cancel: vi.fn(),
  });
}

// The arrival page (/account) and its part of an unconfirmed login state: the recovery screen there checks the
// session again.
describe('AccountArrivalPageClient', () => {
  beforeEach(() => sessionIs('authenticated'));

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

  it('an unconfirmed session shows the recovery screen, whose 다시 확인 checks again', () => {
    sessionIs('unavailable');
    render(<AccountArrivalPageClient />);

    expect(
      screen.getByRole('heading', { level: 1, name: sessionRecoveryCopy.title }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: sessionRecoveryCopy.retry }));

    expect(retry).toHaveBeenCalledTimes(1);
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
});
