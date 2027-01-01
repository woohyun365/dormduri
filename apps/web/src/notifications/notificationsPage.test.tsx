import type { ReceivedNotification } from '@repo/notifications-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { AboutScreen, settingsPaths } from '@/screens/settings';
import MePageClient from '@/settings/MePageClient';
import SignedInGate from '@/settings/SignedInGate';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import { expectDone } from '@/done/test-support/expectDone';
import { notificationCopy } from '@/screens/notifications';
import { pickCopy } from '@/screens/ui/model/pickCopy';
import InquiriesPageClient from '@/support/InquiriesPageClient';
import SupportHomePageClient from '@/support/SupportHomePageClient';
import { NotificationFeedProvider } from './NotificationFeedProvider';
import NotificationsPageClient from './NotificationsPageClient';
import { fakeFeed } from './test-support/fakeFeed';

const mockReplace = vi.fn();
const router = { replace: mockReplace, push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));
type Session = ReturnType<typeof useAuthSession>;
const sessionIs = (status: Session['status']) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    reconsentRequired: false,
    resume: vi.fn(),
  } as unknown as Session);

const LIST = 'GET /api/notifications?filter=ALL';
const REREAD = 'GET /api/notifications?filter=ALL&limit=20';
const UNREAD = 'GET /api/notifications?filter=UNREAD';
const UNREAD_AGAIN = 'GET /api/notifications?filter=UNREAD&limit=20';
const MARK_ALL = 'POST /api/notifications/read-all';
const SESSION = 'POST /api/auth/session/resolve';
const at = (minute: number) => `2026-12-20T03:${String(minute).padStart(2, '0')}:00.000Z`;

function replied(
  id: string,
  minute: number,
  readAt: string | null = null,
  ticket = id,
): ReceivedNotification {
  return {
    id,
    kind: 'SUPPORT_TICKET_REPLIED',
    target: { type: 'SUPPORT_TICKET', id: `t-${ticket}` },
    payload: { status: 'WAITING_USER', occurredAt: at(minute) },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: `질문 ${id}`,
    readAt,
    createdAt: at(minute),
  };
}
function chat(id: string, minute: number): ReceivedNotification {
  return {
    id,
    kind: 'CHAT_THREAD_CREATED',
    target: { type: 'CHAT_THREAD', id: `c-${id}` },
    payload: { occurredAt: at(minute) },
    sender: { type: 'USER', displayName: '민지' },
    subject: null,
    readAt: null,
    createdAt: at(minute),
  };
}
const page = (items: readonly ReceivedNotification[], nextCursor: string | null = null) =>
  ok({ items, pageInfo: { hasNextPage: nextCursor !== null, nextCursor } });

const row = (name: RegExp) => screen.findByRole('link', { name });
const rowNames = () =>
  within(screen.getByRole('tabpanel'))
    .getAllByRole('listitem')
    .map((item) => /질문 (\S+) 문의에/.exec(item.textContent)?.[1]);

beforeEach(() => {
  sessionIs('authenticated');
  mockReplace.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('the notification inbox', () => {
  it('works from the service alone when no feed loads', async () => {
    stubBff({ [LIST]: [page([replied('a', 1)])] });
    render(
      <NotificationFeedProvider load={() => Promise.reject(new Error('chunk'))}>
        <NotificationsPageClient />
      </NotificationFeedProvider>,
    );
    expect(await row(/질문 a/)).toHaveAttribute('href', '/support/inquiries/t-a');
    expect(screen.queryByRole('alert')).toBeNull();
    // The count is not known: no number, and the unread row can still be marked.
    expect(screen.getByRole('tab', { name: '안 읽음' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '모두 읽음' })).not.toHaveAttribute('aria-disabled');
  });

  it('puts an arrival on top once and reads it out', async () => {
    const calls = stubBff({ [LIST]: [page([replied('a', 1)])] });
    const feed = fakeFeed(1);
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    await row(/질문 a/);
    await waitFor(() => expect(feed.listening()).toBe(2));

    feed.arrive(replied('b', 2));
    feed.arrive(replied('b', 2));
    expect(rowNames()).toEqual(['b', 'a']);
    expect(screen.getByText('새 알림: 질문 b 문의에 답변이 왔어요.')).toBeInTheDocument();
    expect(calls.map(({ call }) => call)).toEqual([LIST]);
  });

  it('reads the list again when something may have been missed', async () => {
    stubBff({
      [LIST]: [page([replied('a', 1)])],
      [REREAD]: [offline, page([replied('c', 3), replied('a', 1, at(4))])],
    });
    const feed = fakeFeed();
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    expect(await row(/질문 a/)).toHaveTextContent('안 읽음');
    await waitFor(() => expect(feed.listening()).toBe(2));

    await feed.goStale();
    expect(rowNames()).toEqual(['a']);
    await feed.goStale();
    await row(/질문 c/);
    expect(rowNames()).toEqual(['c', 'a']);
    expect(await row(/질문 a/)).not.toHaveTextContent('안 읽음');
  });

  describe('deleting rows', () => {
    const HIDE = 'POST /api/notifications/hide';
    const button = (name: string) => screen.getByRole('button', { name });
    const box = (name: RegExp) => screen.getByRole('checkbox', { name });
    const confirm = async () => {
      const question = await screen.findByRole('alertdialog', { name: '선택한 항목을 지울까요?' });
      fireEvent.click(within(question).getByRole('button', { name: '지우기' }));
    };
    const draw = async () => {
      const feed = fakeFeed(2);
      render(<NotificationsPageClient />, { wrapper: feed.wrapper });
      await row(/질문 a/);
      await waitFor(() => expect(feed.listening()).toBe(2));
      return feed;
    };

    it('deletes read and unread ones from both tabs, and counts the unread ones again', async () => {
      const calls = stubBff({
        [LIST]: [page([replied('c', 3), replied('b', 2, at(4)), replied('a', 1)])],
        [UNREAD]: [page([replied('c', 3), replied('a', 1)])],
        [HIDE]: [ok({ hiddenCount: 2 })],
        [REREAD]: [page([replied('a', 1)])],
        [UNREAD_AGAIN]: [page([replied('a', 1)]), page([replied('a', 1)])],
      });
      const feed = await draw();
      fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
      await waitFor(() => expect(rowNames()).toEqual(['c', 'a']));
      fireEvent.click(screen.getByRole('tab', { name: '전체' }));

      fireEvent.click(button('지우기'));
      expect(screen.queryByRole('button', { name: '모두 읽음' })).toBeNull();
      expect(within(screen.getByRole('tabpanel')).queryByRole('link')).toBeNull();
      fireEvent.click(box(/질문 c/));
      fireEvent.click(box(/질문 b/));
      fireEvent.click(button('2개 지우기'));
      await confirm();
      await expectDone('2개를 지웠어요');

      expect(calls.find(({ call }) => call === HIDE)?.body).toEqual({
        notificationIds: ['c', 'b'],
      });
      await row(/질문 a/);
      expect(rowNames()).toEqual(['a']);
      expect(feed.refreshCount).toHaveBeenCalled();
      expect(button('모두 읽음')).toBeVisible();
      await waitFor(() => expect(screen.getByRole('heading', { name: '알림' })).toHaveFocus());
      fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
      expect(rowNames()).toEqual(['a']);
    });

    it('takes them from both tabs also when the lists cannot be read again', async () => {
      stubBff({
        [LIST]: [page([replied('b', 2), replied('a', 1)])],
        [UNREAD]: [page([replied('b', 2), replied('a', 1)])],
        [HIDE]: [ok({ hiddenCount: 1 })],
        [REREAD]: [offline],
        [UNREAD_AGAIN]: [offline, offline, offline],
      });
      await draw();
      fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
      await waitFor(() => expect(rowNames()).toEqual(['b', 'a']));
      fireEvent.click(screen.getByRole('tab', { name: '전체' }));
      fireEvent.click(button('지우기'));
      fireEvent.click(box(/질문 b/));
      fireEvent.click(button('1개 지우기'));
      await confirm();
      await expectDone('1개를 지웠어요');
      expect(rowNames()).toEqual(['a']);
      fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
      expect(rowNames()).toEqual(['a']);
    });

    it('keeps the way to the rest when all that was read is deleted and cannot be read again', async () => {
      stubBff({
        [LIST]: [page([replied('b', 2), replied('a', 1)], 'next')],
        [HIDE]: [ok({ hiddenCount: 2 })],
        [REREAD]: [offline],
        [`${LIST}&cursor=next`]: [page([replied('z', 0)])],
      });
      await draw();
      fireEvent.click(button('지우기'));
      fireEvent.click(button('전체 선택'));
      fireEvent.click(button('2개 지우기'));
      await confirm();
      await expectDone('2개를 지웠어요');
      expect(screen.queryByText(notificationCopy.empty.title)).toBeNull();
      expect(screen.queryByRole('button', { name: '지우기' })).toBeNull();
      fireEvent.click(button('더 보기'));
      await row(/질문 z/);
      expect(button('지우기')).toBeVisible();
    });

    it('comes back with the tab that was open once the inbox has a row again', async () => {
      stubBff({
        [LIST]: [page([replied('a', 1)])],
        [UNREAD]: [page([replied('a', 1)])],
        [HIDE]: [ok({ hiddenCount: 1 })],
        [REREAD]: [page([])],
        [UNREAD_AGAIN]: [page([])],
      });
      const feed = await draw();
      fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
      await waitFor(() => expect(rowNames()).toEqual(['a']));
      fireEvent.click(button('지우기'));
      fireEvent.click(button('전체 선택'));
      fireEvent.click(button('1개 지우기'));
      await confirm();
      await screen.findByText(notificationCopy.empty.title);
      await feed.arrive(replied('c', 3));
      await row(/질문 c/);
      expect(screen.getByRole('tab', { name: /안 읽음/ })).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(button('지우기'));
      fireEvent.click(button('전체 선택'));
      expect(button('1개 지우기')).toBeVisible();
    });

    it('ends the picking when the other tab is opened, and picks from that one', async () => {
      stubBff({
        [LIST]: [page([replied('b', 2, at(4)), replied('a', 1)])],
        [UNREAD]: [page([replied('a', 1)])],
      });
      await draw();
      fireEvent.click(button('지우기'));
      fireEvent.click(button('전체 선택'));
      expect(button('2개 지우기')).toBeVisible();
      fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
      expect(screen.queryByRole('checkbox')).toBeNull();
      await waitFor(() => expect(rowNames()).toEqual(['a']));
      fireEvent.click(button('지우기'));
      fireEvent.click(button('전체 선택'));
      expect(button('1개 지우기')).toBeVisible();
      fireEvent.click(screen.getByRole('tab', { name: '전체' }));
      expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('keeps them and says so when it does not go through', async () => {
      stubBff({
        [LIST]: [page([replied('b', 2), replied('a', 1)])],
        [HIDE]: [offline],
        [REREAD]: [page([replied('b', 2), replied('a', 1)])],
      });
      await draw();
      fireEvent.click(button('지우기'));
      fireEvent.click(box(/질문 b/));
      fireEvent.click(button('1개 지우기'));
      await confirm();
      expect(await screen.findByText('지우지 못했어요')).toBeVisible();
      expect(screen.getByText(pickCopy.again.unreached)).toBeVisible();
      expect(box(/질문 b/)).toBeChecked();
      expect(rowNames()).toEqual(['b', 'a']);
    });
  });

  it('keeps what arrives while the list is read again', async () => {
    const reread = Promise.withResolvers<ReturnType<typeof page>>();
    stubBff({ [LIST]: [page([replied('a', 1)])], [REREAD]: [reread.promise] });
    const feed = fakeFeed();
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    await row(/질문 a/);
    await waitFor(() => expect(feed.listening()).toBe(2));

    await feed.goStale();
    feed.arrive(replied('b', 2));
    await act(async () => reread.resolve(page([replied('a', 1, at(3))])));
    expect(rowNames()).toEqual(['b', 'a']);
    expect(await row(/질문 a/)).not.toHaveTextContent('안 읽음');
  });

  it('reads the first page once more when something arrived while it loaded', async () => {
    const first = Promise.withResolvers<ReturnType<typeof page>>();
    const calls = stubBff({
      [LIST]: [first.promise],
      [REREAD]: [page([replied('b', 2), replied('a', 1)])],
    });
    const feed = fakeFeed();
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    await waitFor(() => expect(feed.listening()).toBe(2));

    feed.arrive(replied('b', 2));
    await act(async () => first.resolve(page([replied('a', 1)])));
    await row(/질문 b/);
    expect(rowNames()).toEqual(['b', 'a']);
    expect(calls.map(({ call }) => call)).toEqual([LIST, REREAD]);
  });

  it('marks a row read from the press, and puts the mark back and says so when it failed', async () => {
    const calls = stubBff({
      [LIST]: [page([chat('a', 2), chat('b', 1)])],
      'POST /api/notifications/a/read': [ok({ id: 'a', readAt: at(5) })],
      'POST /api/notifications/b/read': [refused(503, 'X'), ok({ id: 'b', readAt: at(6) })],
    });
    const feed = fakeFeed(2);
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    const [first, second] = await screen.findAllByRole('button', { name: /새 대화가 시작됐어요/ });
    await waitFor(() => expect(feed.listening()).toBe(2));
    if (!first || !second) throw new Error('two rows expected');

    fireEvent.click(first);
    expect(first).not.toHaveTextContent('안 읽음');
    await waitFor(() => expect(feed.refreshCount).toHaveBeenCalledOnce());
    expect(first).not.toHaveTextContent('안 읽음');

    fireEvent.click(second);
    expect(second).not.toHaveTextContent('안 읽음');
    await waitFor(() => expect(second).toHaveTextContent('안 읽음'));
    expect(feed.refreshCount).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('alert')).toHaveTextContent('읽음으로 표시하지 못했어요');
    expect(second.closest('li')).toContainElement(screen.getByRole('alert'));

    fireEvent.click(second);
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(feed.refreshCount).toHaveBeenCalledTimes(3));
    expect(calls.filter(({ call }) => call.startsWith('POST'))).toHaveLength(3);
  });

  it('takes the line from the service when an answer came on it while its mark failed', async () => {
    const mark = Promise.withResolvers<ReturnType<typeof refused>>();
    const again = replied('b', 2, null, 'a');
    stubBff({
      [LIST]: [page([replied('a', 1)])],
      [REREAD]: [
        ok({
          items: [{ ...again, line: { count: 2, report: null } }],
          pageInfo: { hasNextPage: false, nextCursor: null },
        }),
      ],
      'POST /api/notifications/a/read': [mark.promise],
    });
    const feed = fakeFeed(1);
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    fireEvent.click(await row(/질문 a/));
    await waitFor(() => expect(feed.listening()).toBe(2));

    feed.arrive(again);
    expect(await row(/질문 b/)).not.toHaveTextContent('2개');
    await act(async () => mark.resolve(refused(503, 'X')));
    await waitFor(async () => expect(await row(/질문 b/)).toHaveTextContent('2개'));
  });

  it('takes the mark as made when only its answer was lost, and reads the count again', async () => {
    const calls = stubBff({
      [LIST]: [page([chat('a', 1)])],
      [REREAD]: [page([{ ...chat('a', 1), readAt: at(5) }])],
      'POST /api/notifications/a/read': [offline],
    });
    const feed = fakeFeed(1);
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    const pressed = await screen.findByRole('button', { name: /새 대화가 시작됐어요/ });
    await waitFor(() => expect(feed.listening()).toBe(2));

    fireEvent.click(pressed);
    await waitFor(() => expect(calls.map(({ call }) => call)).toContain(REREAD));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(pressed).not.toHaveTextContent('안 읽음');
    expect(feed.refreshCount).toHaveBeenCalledOnce();
  });

  it('reads the count again when a mark fails after the member left the list', async () => {
    const mark = Promise.withResolvers<ReturnType<typeof refused>>();
    stubBff({
      [LIST]: [page([replied('a', 1)])],
      'POST /api/notifications/a/read': [mark.promise],
    });
    const feed = fakeFeed(1);
    const { unmount } = render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    const pressed = await row(/질문 a/);
    await waitFor(() => expect(feed.listening()).toBe(2));

    fireEvent.click(pressed);
    unmount();
    expect(feed.refreshCount).not.toHaveBeenCalled();
    await act(async () => mark.resolve(refused(503, 'X')));
    expect(feed.refreshCount).toHaveBeenCalledOnce();
  });

  it('reads the unread list from the service when its tab is opened, and again each time', async () => {
    const calls = stubBff({
      [LIST]: [page([replied('a', 2, at(3)), replied('b', 1)])],
      [UNREAD]: [page([replied('b', 1), replied('old', 0)])],
      [UNREAD_AGAIN]: [page([replied('old', 0)])],
    });
    render(<NotificationsPageClient />, { wrapper: fakeFeed(2).wrapper });
    await row(/질문 a/);
    expect(calls).toHaveLength(1);

    fireEvent.click(screen.getByRole('tab', { name: /안 읽음\s*2/ }));
    await row(/질문 old/);
    expect(rowNames()).toEqual(['b', 'old']);
    fireEvent.click(screen.getByRole('tab', { name: '전체' }));
    fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
    await waitFor(() => expect(rowNames()).toEqual(['old']));
  });

  it('marks all read and reads the list again, or says it could not', async () => {
    stubBff({
      [LIST]: [page([replied('a', 1)])],
      [MARK_ALL]: [offline, ok({ updatedCount: 1, readAt: at(5) })],
      [REREAD]: [page([replied('a', 1, at(5))])],
    });
    const feed = fakeFeed(1);
    render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    await row(/질문 a/);
    await waitFor(() => expect(feed.listening()).toBe(2));

    fireEvent.click(await screen.findByRole('button', { name: '모두 읽음' }));
    expect(await screen.findByText('모두 읽음으로 표시하지 못했어요')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '모두 읽음' }));
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /질문 a/ })).not.toHaveTextContent('안 읽음'),
    );
    expect(feed.refreshCount).toHaveBeenCalledOnce();
    expect(screen.getByText('모두 읽음으로 표시했어요.')).toBeInTheDocument();
    expect(screen.queryByText('모두 읽음으로 표시하지 못했어요')).toBeNull();
  });

  it('shows every row read once all were marked, also when the list cannot be read again', async () => {
    stubBff({
      [LIST]: [page([replied('b', 2), replied('a', 1)])],
      [MARK_ALL]: [ok({ updatedCount: 2, readAt: at(5) })],
      [REREAD]: [offline],
    });
    render(<NotificationsPageClient />, { wrapper: fakeFeed(2).wrapper });
    fireEvent.click(await screen.findByRole('button', { name: '모두 읽음' }));
    expect(await screen.findByText('모두 읽음으로 표시했어요.')).toBeInTheDocument();
    expect(await row(/질문 a/)).not.toHaveTextContent('안 읽음');
    expect(await row(/질문 b/)).not.toHaveTextContent('안 읽음');
  });

  it('adds the next page under the list', async () => {
    stubBff({
      [LIST]: [page([replied('a', 2)], 'c1')],
      'GET /api/notifications?filter=ALL&cursor=c1': [refused(503, 'X'), page([replied('b', 1)])],
    });
    render(<NotificationsPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    expect(await screen.findByText('이전 알림을 불러오지 못했어요')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(await row(/질문 b/)).toHaveFocus();
    expect(rowNames()).toEqual(['a', 'b']);
  });

  it('gives the focus to the next page also when it is asked for again the moment one failed', async () => {
    stubBff({
      [LIST]: [page([replied('a', 2)], 'c1')],
      'GET /api/notifications?filter=ALL&cursor=c1': [refused(503, 'X'), page([replied('b', 1)])],
    });
    render(<NotificationsPageClient />);
    const more = await screen.findByRole('button', { name: '더 보기' });
    // The observer hears of the words as they are drawn, before React runs the effects of that drawing.
    const failed = new MutationObserver(() => {
      if (!screen.queryByText('이전 알림을 불러오지 못했어요')) return;
      failed.disconnect();
      screen.getByRole('button', { name: '더 보기' }).click();
    });
    failed.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(more);
    const added = await row(/질문 b/);
    await waitFor(() => expect(added).toHaveFocus());
  });

  it('sends a member whose session ended to the login that comes back here', async () => {
    stubBff({
      [LIST]: [refused(401, 'AUTH_SESSION_INVALID')],
      [SESSION]: [ok({ status: 'unauthenticated' })],
    });
    render(<NotificationsPageClient />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Fnotifications'),
    );
  });

  it('sends the member away when marking a row was refused, but not from the page the row opened', async () => {
    const late = Promise.withResolvers<ReturnType<typeof refused>>();
    stubBff({
      [LIST]: [page([chat('a', 2), replied('b', 1)])],
      'POST /api/notifications/a/read': [refused(401, 'AUTH_SESSION_INVALID')],
      'POST /api/notifications/b/read': [late.promise],
      [SESSION]: [ok({ status: 'unauthenticated' }), ok({ status: 'unauthenticated' })],
    });
    const { unmount } = render(<NotificationsPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: /새 대화가 시작됐어요/ }));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Fnotifications'),
    );
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(await row(/질문 b/));
    unmount();
    await act(async () => late.resolve(refused(401, 'AUTH_SESSION_INVALID')));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(mockReplace).toHaveBeenCalledOnce();
  });

  it('reads and follows nothing before the session check, and stops when it leaves', async () => {
    sessionIs('loading');
    const calls = stubBff({ [LIST]: [page([])] });
    const feed = fakeFeed();
    const { rerender, unmount } = render(<NotificationsPageClient />, { wrapper: feed.wrapper });
    await act(async () => undefined);
    expect(calls).toEqual([]);
    expect(feed.follow).not.toHaveBeenCalled();

    sessionIs('authenticated');
    rerender(<NotificationsPageClient />);
    expect(await screen.findByText('아직 받은 알림이 없어요')).toBeVisible();
    await waitFor(() => expect(feed.follow).toHaveBeenCalledOnce());
    unmount();
    expect(feed.leave).toHaveBeenCalledOnce();
    expect(feed.listening()).toBe(0);
  });
});

describe('the unread count in the bar', () => {
  const bell = (name: string) =>
    waitFor(() =>
      expect(screen.getAllByRole('link', { name })[0]).toHaveAttribute('href', '/notifications'),
    );
  it.each([
    ['the member hub', <MePageClient key="me" />],
    ['the inquiries', <InquiriesPageClient key="inquiries" />],
    ['the help center home', <SupportHomePageClient key="support" mayBeSignedIn />],
    [
      'a page the server draws',
      <SignedInGate key="about" path={settingsPaths.about}>
        <AboutScreen version="1.0.0" />
      </SignedInGate>,
    ],
  ])('reaches %s', async (_name, element) => {
    stubBff({});
    render(element, { wrapper: fakeFeed(4).wrapper });
    await bell('알림, 안 읽은 알림 4개');
  });

  it('stays out where no feed stands or no one is signed in', async () => {
    stubBff({});
    const { unmount } = render(<MePageClient />);
    await bell('알림');
    unmount();

    sessionIs('unauthenticated');
    const feed = fakeFeed(4);
    render(<SupportHomePageClient mayBeSignedIn={false} />, { wrapper: feed.wrapper });
    await act(async () => undefined);
    expect(feed.follow).not.toHaveBeenCalled();
  });
});
