import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import { arrivalCopy } from '@/screens/account';
import { sessionRecoveryCopy } from '@/screens/auth';
import AccountArrivalPageClient from '../AccountArrivalPageClient';
import { leaveForLanding } from '../leaveForLanding';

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

vi.mock('@/auth/api', () => ({
  authApi: { logout: vi.fn() },
}));

vi.mock('../leaveForLanding', () => ({ leaveForLanding: vi.fn() }));

const mockSession = vi.mocked(useAuthSession);
const mockLogout = vi.mocked(authApi.logout);
const mockLeave = vi.mocked(leaveForLanding);
const retry = vi.fn();

type SessionStatus = ReturnType<typeof useAuthSession>['status'];

function sessionIs(status: SessionStatus) {
  mockSession.mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    code: status === 'unavailable' ? 'AUTH_SESSION_UNAVAILABLE' : undefined,
    retry,
  });
}

const logoutButton = () => screen.getByRole('button', { name: arrivalCopy.logout });

// The arrival page (/account, plan D-AS4) and its part of an unconfirmed login state: the recovery screen there checks the
// session again and never logs out.
describe('AccountArrivalPageClient', () => {
  beforeEach(() => {
    sessionIs('authenticated');
    mockLogout.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the arrival screen to a signed-in member', () => {
    render(<AccountArrivalPageClient />);

    expect(screen.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('sends a member who is not signed in to the login screen that comes back here', () => {
    sessionIs('unauthenticated');
    const { container } = render(<AccountArrivalPageClient />);

    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Faccount');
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
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    render(<AccountArrivalPageClient />);

    await act(async () => {
      fireEvent.click(logoutButton());
    });
    expect(logoutButton()).toBeDisabled();
    expect(screen.getByText(arrivalCopy.loggingOut)).toHaveAttribute('role', 'status');

    await act(async () => {
      finish();
    });
    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('says so when the logout could not reach the service and keeps the button for another try', async () => {
    mockLogout.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<AccountArrivalPageClient />);

    await act(async () => {
      fireEvent.click(logoutButton());
    });

    expect(screen.getByRole('alert')).toHaveTextContent(arrivalCopy.logoutFailed);
    expect(logoutButton()).toBeEnabled();
    expect(mockLeave).not.toHaveBeenCalled();
  });
});
