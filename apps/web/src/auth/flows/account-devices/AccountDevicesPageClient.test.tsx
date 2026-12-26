import type { AuthSessionDevice } from '@repo/account-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '@/auth/api';
import { useAuthSession } from '@/auth/hooks';
import { devicesCopy } from '@/screens/account/devices';
import { sessionRecoveryCopy } from '@/screens/auth/session-recovery';
import AccountDevicesPageClient from './AccountDevicesPageClient';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn() };
});

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} />
  ),
  getImageProps: ({ alt }: { alt: string }) => ({ props: { src: '/x.png', alt } }),
}));

vi.mock('@/auth/api', () => ({
  accountApi: { listSessions: vi.fn(), revokeSession: vi.fn(), revokeOtherSessions: vi.fn() },
}));

const mockSession = vi.mocked(useAuthSession);
const mockList = vi.mocked(accountApi.listSessions);
const mockRevoke = vi.mocked(accountApi.revokeSession);
const mockRevokeOthers = vi.mocked(accountApi.revokeOtherSessions);

const devices: AuthSessionDevice[] = [
  {
    id: 'this',
    clientKind: 'WEB',
    deviceName: 'Chrome · macOS',
    createdAt: '2026-12-01T00:00:00Z',
    lastUsedAt: '2026-12-09T06:02:00Z',
    current: true,
  },
  {
    id: 'safari',
    clientKind: 'WEB',
    deviceName: 'Safari · iOS',
    createdAt: '2026-12-02T00:00:00Z',
    lastUsedAt: '2026-12-08T14:40:00Z',
    current: false,
  },
];

async function endSafari() {
  fireEvent.click(
    await screen.findByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` }),
  );
  const question = screen.getByRole('group', { name: devicesCopy.confirmTitle });
  await act(async () => {
    fireEvent.click(within(question).getByRole('button', { name: devicesCopy.logout }));
  });
}

async function endOthers() {
  fireEvent.click(await screen.findByRole('button', { name: devicesCopy.logoutOthers }));
  const question = screen.getByRole('group', { name: devicesCopy.othersConfirmTitle });
  await act(async () => {
    fireEvent.click(within(question).getByRole('button', { name: devicesCopy.othersConfirm }));
  });
}

function sessionOf(overrides: Partial<ReturnType<typeof useAuthSession>> = {}) {
  return {
    user: null,
    status: 'authenticated' as const,
    isLoading: false,
    code: undefined,
    reconsentRequired: false,
    retry: vi.fn(),
    cancel: vi.fn(),
    ...overrides,
  } as ReturnType<typeof useAuthSession>;
}

// The device list page (/account/devices).
describe('AccountDevicesPageClient', () => {
  beforeEach(() => {
    mockSession.mockReturnValue(sessionOf());
    mockList.mockResolvedValue({ ok: true, data: devices });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('says that the connection is slow once the list is read for five seconds', () => {
    vi.useFakeTimers();
    mockList.mockReturnValue(new Promise(() => undefined));
    render(<AccountDevicesPageClient />);
    act(() => vi.advanceTimersByTime(4_999));
    expect(screen.queryByText(/시간이 걸리고 있어요/u)).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('로그인한 기기를 불러오는 데 시간이 걸리고 있어요.')).toBeVisible();
  });

  it('lists the devices and ends another device after the question, taking it off the list', async () => {
    mockRevoke.mockResolvedValue({ ok: true, data: null });
    render(<AccountDevicesPageClient />);

    await endSafari();

    expect(mockRevoke).toHaveBeenCalledWith('safari');
    expect(
      screen.queryByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` }),
    ).toBeNull();
    expect(document.activeElement).toHaveTextContent(devicesCopy.loggedOut('Safari · iOS'));
  });

  // The session check renews the 15-minute access cookie, so the list read waits for it (AU-R76).
  it('reads the list only once the session check said signed in', async () => {
    mockSession.mockReturnValue(sessionOf({ status: 'loading', isLoading: true }));
    const { rerender } = render(<AccountDevicesPageClient />);
    expect(mockList).not.toHaveBeenCalled();

    mockSession.mockReturnValue(sessionOf());
    rerender(<AccountDevicesPageClient />);

    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Safari · iOS')).toBeInTheDocument();
  });

  it.each([
    ['has ended', sessionOf({ status: 'unauthenticated' }), '/login?next=%2Faccount%2Fdevices'],
    [
      'waits for reconsent',
      sessionOf({ reconsentRequired: true }),
      '/reconsent?next=%2Faccount%2Fdevices',
    ],
  ])(
    'does not read the list for a session that %s, which the gate sends away',
    async (_name, session, to) => {
      mockSession.mockReturnValue(session);
      render(<AccountDevicesPageClient />);

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(to));
      expect(mockList).not.toHaveBeenCalled();
    },
  );

  it('takes a device the service no longer knows off the list and says so', async () => {
    mockRevoke.mockResolvedValue({ ok: false, status: 404, code: 'AUTH_SESSION_NOT_FOUND' });
    render(<AccountDevicesPageClient />);

    await endSafari();

    expect(screen.getByText(devicesCopy.gone)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` }),
    ).toBeNull();
  });

  it('keeps the device and says a failed logout', async () => {
    mockRevoke.mockResolvedValue({ ok: false, status: 500 });
    render(<AccountDevicesPageClient />);

    await endSafari();

    expect(screen.getByRole('alert')).toHaveTextContent(devicesCopy.logoutFailed.title);
    expect(
      screen.getByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` }),
    ).toBeInTheDocument();
  });

  it('sends a session that waits for reconsent to the reconsent screen from the list read (API 403)', async () => {
    mockList.mockResolvedValue({ ok: false, status: 403, code: 'AUTH_RECONSENT_REQUIRED' });
    render(<AccountDevicesPageClient />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/reconsent?next=%2Faccount%2Fdevices'),
    );
  });

  it('stops at a way to read the list again when it could not load, and reads it again', async () => {
    mockList.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<AccountDevicesPageClient />);

    const retry = await screen.findByRole('button', { name: devicesCopy.loadFailed.retry });
    await act(async () => {
      fireEvent.click(retry);
    });

    expect(mockList).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Safari · iOS')).toBeInTheDocument();
  });

  // A session check that failed shows the recovery screen, which checks again and never
  // logs out.
  it('shows the recovery screen when the session could not be confirmed', () => {
    const retry = vi.fn();
    mockSession.mockReturnValue(
      sessionOf({ status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE', retry }),
    );
    render(<AccountDevicesPageClient />);

    expect(screen.queryByRole('heading', { name: devicesCopy.title })).toBeNull();
    expect(mockList).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: sessionRecoveryCopy.retry }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('ends every other device after the question, says how many ended and reads the list again', async () => {
    mockRevokeOthers.mockResolvedValue({ ok: true, data: { revokedCount: 1 } });
    render(<AccountDevicesPageClient />);
    await screen.findByText('Safari · iOS');
    mockList.mockResolvedValue({ ok: true, data: devices.slice(0, 1) });

    await endOthers();

    expect(mockRevokeOthers).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toHaveTextContent(devicesCopy.loggedOutOthers(1));
    expect(screen.queryByText('Safari · iOS')).toBeNull();
    expect(screen.queryByRole('button', { name: devicesCopy.logoutOthers })).toBeNull();
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    expect(screen.getByText(devicesCopy.loggedOutOthers(1))).toBeInTheDocument();
  });

  it('says no other device was left when the service ended none, still a success', async () => {
    mockRevokeOthers.mockResolvedValue({ ok: true, data: { revokedCount: 0 } });
    render(<AccountDevicesPageClient />);

    await endOthers();

    expect(document.activeElement).toHaveTextContent(devicesCopy.noOthers);
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
  });

  it('keeps the list it shows when reading it again after the logout fails', async () => {
    mockRevokeOthers.mockResolvedValue({ ok: true, data: { revokedCount: 1 } });
    render(<AccountDevicesPageClient />);
    await screen.findByText('Safari · iOS');
    mockList.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await endOthers();

    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Chrome · macOS')).toBeInTheDocument();
    expect(screen.getByText(devicesCopy.loggedOutOthers(1))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: devicesCopy.loadFailed.retry })).toBeNull();
  });

  it('keeps the devices, says a failed logout of the other devices with the focus on it and reads the list again', async () => {
    mockRevokeOthers.mockResolvedValue({ ok: false, status: 503 });
    render(<AccountDevicesPageClient />);

    await endOthers();

    expect(screen.getByRole('alert')).toHaveTextContent(devicesCopy.logoutFailed.title);
    expect(document.activeElement).toHaveTextContent(devicesCopy.logoutFailed.title);
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Safari · iOS')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: devicesCopy.logoutOthers })).toBeInTheDocument();
  });

  it('shows the devices left once the logout of the other devices lost its answer', async () => {
    mockRevokeOthers.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<AccountDevicesPageClient />);
    await screen.findByText('Safari · iOS');
    mockList.mockResolvedValue({ ok: true, data: devices.slice(0, 1) });

    await endOthers();

    expect(screen.getByRole('alert')).toHaveTextContent(devicesCopy.logoutNetwork.title);
    await waitFor(() => expect(screen.queryByText('Safari · iOS')).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent(devicesCopy.logoutNetwork.title);
  });

  it('moves the focus to the row question when a row is asked while every other device is asked', async () => {
    render(<AccountDevicesPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: devicesCopy.logoutOthers }));

    fireEvent.click(screen.getByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` }));

    expect(screen.queryByRole('group', { name: devicesCopy.othersConfirmTitle })).toBeNull();
    const question = screen.getByRole('group', { name: devicesCopy.confirmTitle });
    expect(within(question).getByRole('button', { name: devicesCopy.cancel })).toHaveFocus();
  });

  it.each([
    ['has ended (401)', { ok: false, status: 401 }, '/login?next=%2Faccount%2Fdevices'],
    [
      'waits for reconsent (403)',
      { ok: false, status: 403, code: 'AUTH_RECONSENT_REQUIRED' },
      '/reconsent?next=%2Faccount%2Fdevices',
    ],
  ] as const)(
    'sends a session that %s away when it ends the other devices',
    async (_name, refusal, to) => {
      mockRevokeOthers.mockResolvedValue(refusal);
      render(<AccountDevicesPageClient />);

      await endOthers();

      expect(mockReplace).toHaveBeenCalledWith(to);
    },
  );
});
