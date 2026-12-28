import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveForLanding, useAuthSession } from '@/auth/hooks';
import { makeCurrentUser } from '@/test/current-user';
import { NoticeRecord } from '@/notices/shown/noticeRecord';
import SettingsPageClient from './SettingsPageClient';
import { offline, ok, refused, stubBff } from './test-support/memberPage';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn(), leaveForLanding: vi.fn() };
});

const cancel = vi.fn();
function sessionIs(status: ReturnType<typeof useAuthSession>['status']) {
  vi.mocked(useAuthSession).mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    reconsentRequired: false,
    resume: vi.fn(),
    cancel,
  });
}

const ME = 'GET /api/users/me';
const LOGOUT = 'POST /api/auth/logout';
const RECOVERY = 'GET /api/auth/recovery-email';
const noRecovery = () => ok({ status: 'NONE' });
const DEVICES = 'GET /api/auth/sessions';
const device = (id: string, deviceName: string, current = false) => ({
  id,
  clientKind: 'WEB',
  deviceName,
  createdAt: '2026-12-01T03:00:00.000Z',
  lastUsedAt: '2026-12-01T03:00:00.000Z',
  current,
});
const twoDevices = () =>
  ok({ sessions: [device('a', 'Safari · iOS'), device('b', 'Chrome · macOS', true)] });
/** The reads beside the member's own. */
const beside = () => ({ [RECOVERY]: [noRecovery()], [DEVICES]: [twoDevices()] });
/** The page's own rows: the menu beside them has the same ways from lg. */
const rows = () => within(screen.getByRole('region', { name: '계정' }));
const logoutButton = () => screen.getByRole('button', { name: '로그아웃' });

// The settings hub (/settings): the signed-in gate, the one read and logging out.
describe('SettingsPageClient', () => {
  beforeEach(() => sessionIs('authenticated'));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows the login address once it is read', async () => {
    let answer = (_reply: ReturnType<typeof ok>) => {};
    const pending = new Promise<ReturnType<typeof ok>>((resolve) => {
      answer = resolve;
    });
    stubBff({ ...beside(), [ME]: [pending] });
    render(<SettingsPageClient />);

    // A quick read is not told about; one that takes a while is, and its end too.
    const loading = '계정 정보를 불러오고 있어요.';
    expect(screen.queryByText(loading)).toBeNull();
    expect(await screen.findByText(loading)).toBeInTheDocument();
    answer(ok(makeCurrentUser()));
    expect(await screen.findByText('member@example.com')).toBeInTheDocument();
    expect(screen.queryByText(loading)).toBeNull();
    expect(screen.getByText('계정 정보를 불러왔어요.')).toBeInTheDocument();
  });

  it('says nothing of a read that ends at once', async () => {
    stubBff({ ...beside(), [ME]: [ok(makeCurrentUser())] });
    render(<SettingsPageClient />);
    expect(await screen.findByText('member@example.com')).toBeInTheDocument();
    expect(screen.queryByText(/불러(오고 있어요|왔어요)/)).toBeNull();
  });

  it('sends a visitor who is not signed in to the login that comes back here and reads nothing', () => {
    sessionIs('unauthenticated');
    const calls = stubBff({});
    const { container } = render(<SettingsPageClient />);

    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsettings');
    expect(container).toBeEmptyDOMElement();
    expect(calls).toEqual([]);
  });

  it('keeps every row when the read failed and reads again on 다시 불러오기', async () => {
    stubBff({ ...beside(), [ME]: [refused(500, 'X'), ok(makeCurrentUser())] });
    render(<SettingsPageClient />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('계정 정보를 불러오지 못했어요');
    expect(rows().getByRole('link', { name: /비밀번호 변경/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(await screen.findByText('member@example.com')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says a read that runs long is slow and still takes its answer', async () => {
    vi.useFakeTimers();
    let answer = (_reply: ReturnType<typeof ok>) => {};
    stubBff({ ...beside(), [ME]: [new Promise((resolve) => (answer = resolve))] });
    render(<SettingsPageClient />);

    await act(() => vi.advanceTimersByTimeAsync(4_999));
    expect(screen.getByText('계정 정보를 불러오고 있어요.')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText('계정 정보를 불러오는 데 시간이 걸리고 있어요.')).toBeInTheDocument();
    await act(async () => {
      answer(ok(makeCurrentUser()));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('member@example.com')).toBeInTheDocument();
  });

  it.each([
    ['AUTH_RECONSENT_REQUIRED', 403, '/reconsent?next=%2Fsettings'],
    ['AUTH_REQUIRED', 401, '/login?next=%2Fsettings'],
  ])('sends a read refused as %s to %s', async (code, status, path) => {
    stubBff({
      ...beside(),
      [ME]: [refused(status, code)],
      'POST /api/auth/session/resolve': [ok({ status: 'unauthenticated' })],
    });
    render(<SettingsPageClient />);

    await vi.waitFor(() => expect(mockReplace).toHaveBeenCalledWith(path));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    [
      'the address kept',
      ok({ status: 'REGISTERED', email: 'roommate@example.com' }),
      'roommate@example.com',
    ],
    ['that none is kept', noRecovery(), '등록하지 않음'],
  ])('shows %s in the recovery address row, which opens its page', async (_what, reply, value) => {
    stubBff({ ...beside(), [ME]: [ok(makeCurrentUser())], [RECOVERY]: [reply] });
    render(<SettingsPageClient />);

    expect(await screen.findByText(value)).toBeInTheDocument();
    expect(rows().getByRole('link', { name: /복구 이메일/ })).toHaveAttribute(
      'href',
      '/settings/recovery-email',
    );
  });

  it('keeps the account box blank while the recovery address is read, and leaves only its value out after that read failed', async () => {
    let answer = (_reply: ReturnType<typeof ok>) => {};
    stubBff({
      ...beside(),
      [ME]: [ok(makeCurrentUser())],
      [RECOVERY]: [new Promise((resolve) => (answer = resolve))],
    });
    render(<SettingsPageClient />);
    await act(async () => {});
    expect(screen.queryByText('member@example.com')).toBeNull();
    expect(rows().queryByRole('link', { name: /복구 이메일/ })).toBeNull();

    await act(async () => answer(refused(500, 'INTERNAL')));
    expect(await screen.findByText('member@example.com')).toBeInTheDocument();
    const row = rows().getByRole('link', { name: /복구 이메일/ });
    expect(row).toHaveAttribute('href', '/settings/recovery-email');
    expect(row).not.toHaveTextContent('등록하지 않음');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the account while the recovery address goes unanswered, and its value once it is answered', async () => {
    stubBff({
      ...beside(),
      [ME]: [ok(makeCurrentUser())],
      [RECOVERY]: [offline, noRecovery()],
    });
    render(<SettingsPageClient />);
    expect(await screen.findByText('member@example.com')).toBeInTheDocument();
    const row = rows().getByRole('link', { name: /복구 이메일/ });
    expect(row).not.toHaveTextContent('등록하지 않음');
    await vi.waitFor(() => expect(row).toHaveTextContent('등록하지 않음'), { timeout: 3_000 });
  });

  it('shows how many devices are logged in and the name of this one', async () => {
    stubBff({ ...beside(), [ME]: [ok(makeCurrentUser())] });
    render(<SettingsPageClient />);

    expect(await screen.findByText('Chrome · macOS')).toBeInTheDocument();
    expect(screen.queryByText('Safari · iOS')).toBeNull();
    const row = rows().getByRole('link', { name: /로그인한 기기/ });
    expect(row).toHaveTextContent('2대');
    expect(row).toHaveAttribute('href', '/account/devices');
  });

  it('leaves the devices out and keeps the way to them after their read failed', async () => {
    stubBff({ ...beside(), [ME]: [ok(makeCurrentUser())], [DEVICES]: [refused(500, 'INTERNAL')] });
    render(<SettingsPageClient />);

    expect(await screen.findByText('member@example.com')).toBeInTheDocument();
    expect(screen.queryByText('이 기기')).toBeNull();
    const row = rows().getByRole('link', { name: /로그인한 기기/ });
    expect(row).toHaveTextContent(/^로그인한 기기$/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // A late answer of the read can run a session check that sets the login cookie the logout just cleared.
  it('cuts the reads of the recovery address and the devices before the logout goes out', async () => {
    const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(
      async (path) => {
        if (path === '/api/users/me') return Response.json(makeCurrentUser());
        if (path === '/api/auth/logout') {
          expect(signals().map((signal) => signal?.aborted)).toEqual([true, true]);
          return Response.json({ success: true });
        }
        return new Promise<Response>(() => {});
      },
    );
    const signals = () =>
      ['/api/auth/recovery-email', '/api/auth/sessions'].map(
        (read) => fetchMock.mock.calls.find(([path]) => path === read)?.[1]?.signal,
      );
    vi.stubGlobal('fetch', fetchMock);
    render(<SettingsPageClient />);
    await vi.waitFor(() =>
      expect(signals().map((signal) => signal?.aborted)).toEqual([false, false]),
    );

    fireEvent.click(logoutButton());
    await vi.waitFor(() => expect(leaveForLanding).toHaveBeenCalled());
  });

  it("cuts the member's read that still runs before the logout goes out", async () => {
    const signal = () =>
      fetchMock.mock.calls.find(([path]) => path === '/api/users/me')?.[1]?.signal;
    const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(
      async (path) => {
        if (path !== '/api/auth/logout') return new Promise<Response>(() => {});
        expect(signal()?.aborted).toBe(true);
        return Response.json({ success: true });
      },
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<SettingsPageClient />);
    await vi.waitFor(() => expect(signal()?.aborted).toBe(false));

    fireEvent.click(logoutButton());
    await vi.waitFor(() => expect(leaveForLanding).toHaveBeenCalled());
  });

  it('cuts the running session check, logs out once and leaves for the landing page', async () => {
    const calls = stubBff({
      ...beside(),
      [ME]: [ok(makeCurrentUser())],
      [LOGOUT]: [ok({ success: true })],
    });
    render(<SettingsPageClient />);
    await screen.findByText('member@example.com');

    fireEvent.click(logoutButton());
    fireEvent.click(logoutButton());

    expect(cancel).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(leaveForLanding).toHaveBeenCalledTimes(1));
    expect(calls.filter(({ call }) => call === LOGOUT)).toHaveLength(1);
  });

  it("cuts the notices' record read before the logout and lets it go on when the logout failed", async () => {
    const record = { stopRecord: vi.fn(), allowRecord: vi.fn() };
    const calls = stubBff({
      ...beside(),
      [ME]: [ok(makeCurrentUser())],
      [LOGOUT]: [offline],
    });
    render(
      <NoticeRecord value={record}>
        <SettingsPageClient />
      </NoticeRecord>,
    );
    await screen.findByText('member@example.com');
    record.stopRecord.mockImplementation(() =>
      expect(calls.some(({ call }) => call === LOGOUT)).toBe(false),
    );

    fireEvent.click(logoutButton());
    expect(record.stopRecord).toHaveBeenCalledOnce();
    expect(record.allowRecord).not.toHaveBeenCalled();
    await screen.findByRole('alert');
    expect(record.allowRecord).toHaveBeenCalledOnce();
  });

  it('takes no second press while logging out and says so', async () => {
    const calls = stubBff({
      ...beside(),
      [ME]: [ok(makeCurrentUser())],
      [LOGOUT]: [new Promise<never>(() => undefined)],
    });
    render(<SettingsPageClient />);
    await screen.findByText('member@example.com');

    fireEvent.click(logoutButton());
    expect(logoutButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('로그아웃하고 있어요.')).toHaveAttribute('role', 'status');
    fireEvent.click(logoutButton());
    expect(calls.filter(({ call }) => call === LOGOUT)).toHaveLength(1);
    expect(leaveForLanding).not.toHaveBeenCalled();
  });

  it.each([
    ['could not reach the service', offline],
    ['was refused by the service', ok({ success: false })],
  ])('says so when the logout %s and takes another try', async (_what, answer) => {
    stubBff({
      ...beside(),
      [ME]: [ok(makeCurrentUser())],
      [LOGOUT]: [answer, ok({ success: true })],
    });
    render(<SettingsPageClient />);
    await screen.findByText('member@example.com');

    fireEvent.click(logoutButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('로그아웃하지 못했어요');
    expect(leaveForLanding).not.toHaveBeenCalled();

    fireEvent.click(logoutButton());
    await vi.waitFor(() => expect(leaveForLanding).toHaveBeenCalledTimes(1));
  });
});
