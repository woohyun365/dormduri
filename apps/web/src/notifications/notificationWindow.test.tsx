import type { ReceivedNotification } from '@repo/notifications-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ActivityPage } from '@/screens/ui/nav';
import { NotificationWindowContext } from '@/screens/ui/nav/notificationWindow';
import { offline, ok, stubBff } from '@/settings/test-support/memberPage';
import { NotificationWindow } from './NotificationWindow';
import { fakeFeed } from './test-support/fakeFeed';

vi.mock('next/navigation', () => ({
  usePathname: () => '/account/blocks',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const LIST = 'GET /api/notifications?filter=ALL';
const REREAD = `${LIST}&limit=20`;
const MARK_ALL = 'POST /api/notifications/read-all';
const at = (minute: number) => `2026-12-20T03:${String(minute).padStart(2, '0')}:00.000Z`;

const replied = (minute: number): ReceivedNotification => ({
  id: `n${minute}`,
  kind: 'SUPPORT_TICKET_REPLIED',
  target: { type: 'SUPPORT_TICKET', id: `t${minute}` },
  payload: { status: 'WAITING_USER', occurredAt: at(minute) },
  sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
  subject: `질문 ${minute}`,
  readAt: null,
  createdAt: at(minute),
});
const list = (minutes: readonly number[]) =>
  ok({ items: minutes.map(replied), pageInfo: { hasNextPage: false, nextCursor: null } });

const opened = () => within(screen.getByRole('dialog', { name: '알림' }));
const rows = () =>
  opened()
    .getAllByRole('listitem')
    .map((item) => /질문 (\d+)/.exec(item.textContent)?.[1]);

/** Opens the window from the bell of a page that is not the inbox. */
async function openWindow(unread: number) {
  const feed = fakeFeed(unread);
  const load = () => Promise.resolve(NotificationWindow);
  render(
    <NotificationWindowContext value={load}>
      <ActivityPage
        current="blocks"
        viewer={{ signedIn: true, unreadCount: unread }}
        homeHref="/"
        title="차단 관리"
      >
        글
      </ActivityPage>
    </NotificationWindowContext>,
    { wrapper: feed.wrapper },
  );
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /^알림/ })));
  return feed;
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

// The window under the bell (Owner 2026-12-28), with the rows and the reading of the inbox.
it('shows the five newest and marks none of them read by being opened', async () => {
  const calls = stubBff({ [LIST]: [list([7, 6, 5, 4, 3, 2])] });
  await openWindow(6);
  await opened().findByText('질문 7');
  expect(rows()).toEqual(['7', '6', '5', '4', '3']);
  expect(opened().getByRole('link', { name: '전체 보기' })).toHaveAttribute(
    'href',
    '/notifications',
  );
  expect(calls.map(({ call }) => call)).toEqual([LIST]);
});

it('marks only the row that was pressed', async () => {
  const READ = 'POST /api/notifications/n2/read';
  const calls = stubBff({
    [LIST]: [list([2, 1])],
    [READ]: [ok({ notificationId: 'n2', readAt: at(9), updatedCount: 1 })],
  });
  await openWindow(2);
  const row = await opened().findByRole('link', { name: /질문 2/ });
  row.addEventListener('click', (event) => event.preventDefault());
  fireEvent.click(row);
  await waitFor(() => expect(calls.at(-1)?.call).toBe(READ));
  expect(calls).toHaveLength(2);
});

it('takes what arrives on top while it is open', async () => {
  stubBff({ [LIST]: [list([2, 1])] });
  const feed = await openWindow(2);
  await opened().findByText('질문 2');
  await waitFor(() => expect(feed.listening()).toBeGreaterThan(0));
  feed.arrive(replied(3));
  expect(rows()).toEqual(['3', '2', '1']);
  expect(opened().getByText('새 알림: 질문 3 문의에 답변이 왔어요.')).toBeInTheDocument();
});

it('reads again once the page behind it marked what it shows', async () => {
  const read = { ...replied(2), readAt: at(9) };
  stubBff({
    [LIST]: [list([2, 1])],
    [REREAD]: [
      ok({ items: [read, replied(1)], pageInfo: { hasNextPage: false, nextCursor: null } }),
    ],
  });
  const feed = await openWindow(2);
  await opened().findByText('질문 2');
  expect(opened().getAllByText('안 읽음')).toHaveLength(2);
  await feed.see();
  await waitFor(() => expect(opened().getAllByText('안 읽음')).toHaveLength(1));
});

it('marks all read, and says so when it could not', async () => {
  stubBff({
    [LIST]: [list([2, 1])],
    [REREAD]: [offline],
    [MARK_ALL]: [offline, ok({ updatedCount: 2, readAt: at(9) })],
  });
  await openWindow(2);
  await opened().findByText('질문 2');
  const markAll = () => fireEvent.click(opened().getByRole('button', { name: '모두 읽음' }));
  markAll();
  expect(await opened().findByRole('alert')).toHaveTextContent('모두 읽음으로 표시하지 못했어요');
  expect(opened().getAllByText('안 읽음')).toHaveLength(2);
  markAll();
  await waitFor(() => expect(opened().queryByText('안 읽음')).toBeNull());
  expect(opened().queryByRole('alert')).toBeNull();
});
