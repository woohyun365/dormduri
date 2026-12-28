import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NotificationRow } from '../model/notificationRows';
import { NotificationsScreen, type InboxList } from './NotificationsScreen';

const row = (id: string, changes: Partial<NotificationRow> = {}): NotificationRow => ({
  id,
  kind: 'SUPPORT_TICKET_REPLIED',
  subject: `질문 ${id}`,
  sender: '돔두리 운영팀',
  at: '12분 전',
  day: 'today',
  unread: false,
  path: `/support/inquiries/${id}`,
  ...changes,
});
const report = row('r', { kind: 'REPORT_RECEIVED', subject: undefined, path: undefined });

const list = (rows: readonly NotificationRow[], changes: Partial<InboxList> = {}): InboxList => ({
  read: { status: 'ready', value: { rows, hasMore: false } },
  more: 'idle',
  ...changes,
});
const paged = (rows: readonly NotificationRow[], changes: Partial<InboxList> = {}) =>
  list(rows, { read: { status: 'ready', value: { rows, hasMore: true } }, ...changes });

type Props = Parameters<typeof NotificationsScreen>[0];
const inbox = (props: Partial<Props> = {}) => (
  <NotificationsScreen
    all={list([row('a')])}
    unread={list([])}
    unreadCount={0}
    palette="dark"
    {...props}
  />
);
const button = (name: string) => screen.getByRole('button', { name });

describe('NotificationsScreen', () => {
  it('names the sender, the subject and the unread state of a row and opens its page', () => {
    const onRead = vi.fn();
    render(inbox({ all: list([row('a', { unread: true }), row('b')]), unreadCount: 1, onRead }));

    const first = screen.getByRole('link', { name: /질문 a 문의에 답변이 왔어요/ });
    expect(first).toHaveAttribute('href', '/support/inquiries/a');
    expect(first).toHaveTextContent('안 읽음');
    expect(first).toHaveTextContent('돔두리 운영팀 · 12분 전');
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('link', { name: /질문 b/ }));
    expect(onRead.mock.calls).toEqual([['a']]);
  });

  it('draws the picture of the kind, and a member as the first letter of the nickname', () => {
    const chat = row('c', {
      kind: 'CHAT_THREAD_CREATED',
      sender: '민지',
      fromMember: true,
      path: undefined,
    });
    render(inbox({ all: list([row('a'), chat]) }));

    const [first, second] = screen.getAllByRole('listitem');
    // Decoration: the sentence says the kind.
    expect(first?.querySelector('img')).toHaveAttribute('alt', '');
    expect(second?.querySelector('img')).toBeNull();
    expect(within(second!).getByText('민')).toHaveClass('text-fg-on-mark-positive');
  });

  it('marks a row without a page read in place and keeps the focus on it', () => {
    const onRead = vi.fn();
    const { rerender } = render(
      inbox({ all: list([{ ...report, unread: true }]), unreadCount: 1, onRead }),
    );

    const pressed = screen.getByRole('button', { name: /신고가 접수됐어요.*읽음으로 표시/ });
    pressed.focus();
    fireEvent.click(pressed);
    expect(onRead).toHaveBeenCalledExactlyOnceWith('r');

    rerender(inbox({ all: list([report]), onRead }));
    expect(pressed).toHaveFocus();
    expect(pressed).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(pressed);
    expect(onRead).toHaveBeenCalledOnce();
  });

  it('counts the unread tab as the service does and says when the tab is opened', () => {
    const onTab = vi.fn();
    render(inbox({ unread: list([row('u', { unread: true })]), unreadCount: 23, onTab }));

    expect(screen.getByRole('tab', { name: '전체' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^안 읽음\s*23$/ }));
    expect(onTab).toHaveBeenCalledExactlyOnceWith('unread');
    expect(screen.getByRole('link', { name: /질문 u/ })).toBeVisible();
  });

  it('says an empty unread tab apart from an inbox that never got one', () => {
    const { rerender } = render(inbox());
    fireEvent.click(screen.getByRole('tab', { name: /안 읽음/ }));
    expect(screen.getByText('안 읽은 알림이 없어요')).toBeVisible();

    rerender(inbox({ all: list([]) }));
    expect(screen.getByText('아직 받은 알림이 없어요')).toBeVisible();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('button', { name: '모두 읽음' })).toBeNull();
  });

  it('marks all once while it runs, and says when it failed', () => {
    const onMarkAll = vi.fn();
    const { rerender } = render(inbox({ onMarkAll }));
    fireEvent.click(button('모두 읽음'));
    expect(onMarkAll).not.toHaveBeenCalled();

    rerender(inbox({ unreadCount: 2, onMarkAll }));
    fireEvent.click(button('모두 읽음'));
    rerender(inbox({ unreadCount: 2, onMarkAll, markAll: 'pending' }));
    fireEvent.click(button('표시하는 중'));
    expect(onMarkAll).toHaveBeenCalledOnce();

    rerender(inbox({ unreadCount: 2, onMarkAll, markAll: 'failed' }));
    expect(screen.getByText('모두 읽음으로 표시하지 못했어요')).toBeVisible();
    expect(button('모두 읽음')).not.toHaveAttribute('aria-disabled');
  });

  it('gives the focus to the first row the next page brought', () => {
    const onMore = vi.fn();
    const { rerender } = render(inbox({ all: paged([row('a')], { onMore }) }));
    fireEvent.click(button('더 보기'));
    rerender(inbox({ all: paged([row('a')], { onMore, more: 'pending' }) }));
    fireEvent.click(button('불러오는 중'));
    expect(onMore).toHaveBeenCalledOnce();

    rerender(inbox({ all: list([row('new'), row('a'), row('b', { day: 'earlier' })]) }));
    expect(screen.getByRole('link', { name: /질문 b/ })).toHaveFocus();
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('keeps the button of a page that could not be read, and does not move the focus later', () => {
    const { rerender } = render(inbox({ all: paged([row('a')]) }));
    fireEvent.click(button('더 보기'));
    rerender(inbox({ all: paged([row('a')], { more: 'pending' }) }));
    rerender(inbox({ all: paged([row('a')], { more: 'failed' }) }));
    expect(screen.getByText('이전 알림을 불러오지 못했어요')).toBeVisible();
    button('더 보기').focus();

    rerender(inbox({ all: paged([row('new'), row('a')]) }));
    expect(button('더 보기')).toHaveFocus();
  });

  it('reads out a notification that came and leaves the focus where it was', () => {
    const { rerender } = render(inbox());
    const status = screen.getAllByRole('status')[0];
    expect(status).toBeEmptyDOMElement();
    const link = screen.getByRole('link', { name: /질문 a/ });
    link.focus();

    rerender(
      inbox({
        all: list([row('new', { unread: true }), row('a')]),
        unreadCount: 1,
        announcement: { id: 'new', text: '새 알림: 문의에 답변이 왔어요' },
      }),
    );
    expect(status).toHaveTextContent('새 알림: 문의에 답변이 왔어요');
    expect(link).toHaveFocus();
    const [first] = within(screen.getByRole('list', { name: '오늘' })).getAllByRole('link');
    expect(first).toHaveTextContent('질문 new');
  });

  // Owner 2026-12-28: an inbox that turns out empty has no tabs, so they come with the list and never go away again.
  it('draws the tabs with the list and not over the loading read', async () => {
    const { rerender } = render(inbox({ all: list([], { read: { status: 'loading' } }) }));
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('link', { name: /질문/ })).toBeNull();
    expect((await screen.findAllByText(/알림을 불러오/))[0]).toBeInTheDocument();
    rerender(inbox());
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });

  it('shows the unavailable read alone', () => {
    const onRetry = vi.fn();
    render(inbox({ all: list([], { read: { status: 'unavailable' }, onRetry }) }));
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText(/알림을 불러오/)).toBeVisible();
    fireEvent.click(button('다시 불러오기'));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
