import { UNKNOWN_NOTIFICATION_KIND, type ReceivedNotification } from '@repo/notifications-contract';
import type { SupportTicketResponse, SupportTicketStatus } from '@repo/shared/support';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { recall, tellSession } from '@/auth/pageMemory';
import { fakeFeed } from '@/notifications/test-support/fakeFeed';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import { signedIn } from '@/test/member-bff';
import InquiriesPageClient from './InquiriesPageClient';
import InquiryDetailPageClient from './InquiryDetailPageClient';
import { inquiryKeep } from './keptReads';

// An inquiry left open: what the operators do with it appears in its place, and nothing the member is doing is lost.
const mockReplace = vi.fn();
const router = { replace: mockReplace, push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));
type Session = ReturnType<typeof useAuthSession>;
const sessionIs = (restriction?: Session['restriction']) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status: 'authenticated',
    reconsentRequired: false,
    ...(restriction ? { restriction } : {}),
    resume: vi.fn(),
  } as unknown as Session);

const LIST = 'GET /api/support/tickets?group=ACTIVE';
const CLOSED_LIST = 'GET /api/support/tickets?group=CLOSED';
const DETAIL = 'GET /api/support/tickets/t1';
const REPLY = 'POST /api/support/tickets/t1/messages';
const SESSION = 'POST /api/auth/session/resolve';
const at = (minute: number) => `2026-12-20T03:${String(minute).padStart(2, '0')}:00.000Z`;

const ticket = (status: SupportTicketStatus = 'OPEN', id = 't1'): SupportTicketResponse => ({
  id,
  category: 'SEASON',
  subject: `문의 ${id}`,
  status,
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: true,
  lastMessageAt: at(0),
  closedAt: null,
  createdAt: at(0),
  updatedAt: at(0),
});
const message = (id: string, body: string, senderType = 'USER') => ({
  id,
  ticketId: 't1',
  senderType,
  createdAt: at(0),
  body,
});
const first = message('m1', '처음 글');
const answer = message('a1', '운영팀 답변', 'OPERATOR');
const inquiry = (status: SupportTicketStatus, ...later: ReturnType<typeof message>[]) =>
  ok({ ticket: ticket(status), messages: [first, ...later] });
const answered = () => inquiry('WAITING_USER', answer);

const notice = (id = 't1'): ReceivedNotification => ({
  id: 'n1',
  kind: 'SUPPORT_TICKET_REPLIED',
  target: { type: 'SUPPORT_TICKET', id },
  payload: { status: 'WAITING_USER', occurredAt: at(1) },
  sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
  subject: '문의',
  readAt: null,
  createdAt: at(1),
});

const chat: ReceivedNotification = {
  id: 'n3',
  kind: 'CHAT_THREAD_CREATED',
  target: { type: 'CHAT_THREAD', id: 't1' },
  payload: { occurredAt: at(1) },
  sender: { type: 'USER', displayName: '민지' },
  subject: null,
  readAt: null,
  createdAt: at(1),
};

const box = () => screen.getByRole('textbox', { name: '추가 문의' });
const write = (words: string) => {
  box().focus();
  fireEvent.change(box(), { target: { value: words } });
};
const send = () => fireEvent.click(screen.getByRole('button', { name: '보내기' }));
const heard = () =>
  screen
    .getAllByRole('status')
    .map(({ textContent }) => textContent)
    .join('');
const reads = (calls: readonly { call: string }[]) =>
  calls.filter(({ call }) => call === DETAIL).length;

async function open(feed = fakeFeed()) {
  render(<InquiryDetailPageClient id="t1" justSent={false} />, { wrapper: feed.wrapper });
  await screen.findByText('처음 글');
  await waitFor(() => expect(feed.listening()).toBeGreaterThan(0));
  return feed;
}
const arrive = (feed: ReturnType<typeof fakeFeed>, id?: string) =>
  act(async () => feed.arrive(notice(id)));

// What the browser says of a new answer's place, driven by the test.
let place: (target: Element, at: { isIntersecting: boolean; top: number }) => void;
class FakeObserver {
  private readonly targets = new Set<Element>();
  constructor(tell: IntersectionObserverCallback) {
    place = (target, { isIntersecting, top }) => {
      expect(this.targets).toContain(target);
      act(() =>
        tell(
          [{ target, isIntersecting, boundingClientRect: { top } } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        ),
      );
    };
  }
  observe = (target: Element) => void this.targets.add(target);
  disconnect = () => this.targets.clear();
}
const below = { isIntersecting: false, top: 900 };
const onScreen = { isIntersecting: true, top: 0 };
const way = () => screen.queryByRole('button', { name: '새 답변 보기' });
const itemOf = async (words: string) => (await screen.findByText(words)).closest('li')!;

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  sessionIs();
  mockReplace.mockReset();
});
afterEach(() => {
  // The page goes first: what it still has to run needs the observer.
  cleanup();
  vi.unstubAllGlobals();
});

describe('an inquiry left open', () => {
  it('shows an answer when its notification arrives, and tells a screen reader', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered()] });
    const feed = await open();
    await arrive(feed);
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    expect(screen.getByText('확인 필요')).toBeVisible();
    expect(heard()).toContain('새 답변이 왔어요.');
  });

  it('leads to an answer off the screen, until it has been seen', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered()] });
    const feed = await open();
    await arrive(feed);
    const item = await itemOf('운영팀 답변');
    expect(way()).toBeNull();
    place(item, below);
    item.scrollIntoView = vi.fn();
    fireEvent.click(way()!);
    expect(item.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    expect(item).toHaveFocus();
    place(item, onScreen);
    expect(way()).toBeNull();
  });

  it('keeps the way to an answer not seen yet when the inquiry closes after it', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered(), inquiry('CLOSED', answer)] });
    const feed = await open();
    await arrive(feed);
    const item = await itemOf('운영팀 답변');
    place(item, below);
    await arrive(feed);
    await screen.findByText('닫힘');
    expect(heard()).toContain('문의가 닫혔어요.');
    expect(way()).toBeVisible();
    place(item, onScreen);
    expect(way()).toBeNull();
  });

  it('leads to the first of two answers not seen yet, then to the second', async () => {
    const second = message('a2', '둘째 답변', 'OPERATOR');
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered(), inquiry('RESOLVED', answer, second)] });
    const feed = await open();
    await arrive(feed);
    const items = [await itemOf('운영팀 답변')];
    place(items[0]!, below);
    await arrive(feed);
    items.push(await itemOf('둘째 답변'));
    for (const item of items) {
      item.scrollIntoView = vi.fn();
      place(item, below);
    }
    fireEvent.click(way()!);
    expect(items[0]).toHaveFocus();
    place(items[0]!, onScreen);
    fireEvent.click(way()!);
    expect(items[1]).toHaveFocus();
    // Scrolled away again it has still been seen.
    place(items[0]!, below);
    place(items[1]!, onScreen);
    expect(way()).toBeNull();
  });

  it.each([
    ['RESOLVED', '답변 완료', '문의가 답변 완료로 바뀌었어요.'],
    ['CLOSED', '닫힘', '문의가 닫혔어요.'],
  ] as const)('shows an inquiry %s without an answer', async (status, label, line) => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry(status)] });
    const feed = await open();
    await arrive(feed);
    expect(await screen.findByText(label)).toBeVisible();
    expect(heard()).toContain(line);
    expect(heard()).not.toContain('새 답변');
  });

  it('reads nothing for a notification of another inquiry or of anything else', async () => {
    const calls = stubBff({ [DETAIL]: [inquiry('OPEN')] });
    const feed = await open();
    await arrive(feed, 't2');
    await act(async () => feed.arrive(chat));
    expect(reads(calls)).toBe(1);
  });

  it('reads again for a kind it does not know, which may be about this inquiry', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered()] });
    const feed = await open();
    await act(async () =>
      feed.arrive({ id: 'n2', kind: UNKNOWN_NOTIFICATION_KIND, readAt: null, createdAt: at(1) }),
    );
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
  });

  it('reads again when something may have been missed, and says nothing when nothing was', async () => {
    const calls = stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('OPEN'), answered()] });
    const feed = await open();
    await feed.goStale();
    expect(reads(calls)).toBe(2);
    expect(heard()).toBe('');
    await feed.goStale();
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
  });

  it('keeps the page while it reads, and asks once more for all that came meanwhile', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof inquiry>>();
    const calls = stubBff({ [DETAIL]: [inquiry('OPEN'), slow.promise, answered()] });
    const feed = await open();
    await arrive(feed);
    await arrive(feed);
    await feed.goStale();
    expect(screen.getByText('처음 글')).toBeVisible();
    expect(document.querySelector('[data-skeleton]')).toBeNull();
    expect(reads(calls)).toBe(2);
    await act(async () => slow.resolve(inquiry('OPEN')));
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    expect(reads(calls)).toBe(3);
  });

  it('reads once more when a notification came during the first read', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof inquiry>>();
    const calls = stubBff({ [DETAIL]: [slow.promise, answered()] });
    const feed = fakeFeed();
    render(<InquiryDetailPageClient id="t1" justSent={false} />, { wrapper: feed.wrapper });
    await waitFor(() => expect(feed.listening()).toBeGreaterThan(0));
    await arrive(feed);
    await act(async () => slow.resolve(inquiry('OPEN')));
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    expect(reads(calls)).toBe(2);
  });

  it.each([
    ['does not come', offline],
    ['is refused', refused(500, 'INTERNAL')],
  ])('keeps the page and what is being written when the read %s', async (_name, failed) => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), failed, answered()] });
    const feed = await open();
    write('쓰던 글');
    await arrive(feed);
    expect(screen.getByText('처음 글')).toBeVisible();
    expect(box()).toHaveValue('쓰던 글');
    await feed.goStale();
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
  });

  it('keeps what an appeal is about, and does not read it again', async () => {
    const appeal = (status: SupportTicketStatus) => ({
      ...ticket(status),
      category: 'APPEAL' as const,
      appealCategory: 'REPORT_RESULT' as const,
      relatedEntityId: 'r1',
    });
    const record = 'GET /api/reports/r1';
    const calls = stubBff({
      [DETAIL]: [
        ok({ ticket: appeal('OPEN'), messages: [first] }),
        ok({ ticket: appeal('WAITING_USER'), messages: [first, answer] }),
      ],
      [record]: [
        ok({
          report: {
            id: 'r1',
            targetType: 'PROFILE',
            targetNickname: '룸메 후보',
            targetWithdrawn: false,
            reason: 'OTHER',
            receivedAt: at(0),
            status: 'RESOLVED',
            reviewStartedAt: null,
            closedAt: at(0),
            outcome: 'NO_ACTION',
            submission: {
              detail: null,
              optionalActionResult: null,
              seasonId: null,
              seasonLabel: null,
            },
            appeal: null,
          },
        }),
      ],
    });
    const feed = await open();
    const about = await screen.findByRole('list', { name: '이의 신청한 신고 결과' });
    expect(about).toHaveTextContent('룸메 후보');
    await arrive(feed);
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    await arrive(feed);
    await waitFor(() => expect(reads(calls)).toBe(3));
    expect(about).toBeInTheDocument();
    expect(calls.filter(({ call }) => call === record)).toHaveLength(1);
  });

  it('reads as not found once the inquiry was deleted, and asks no more', async () => {
    const calls = stubBff({
      [DETAIL]: [inquiry('OPEN'), refused(404, 'SUPPORT_TICKET_NOT_FOUND')],
    });
    const feed = await open();
    await feed.goStale();
    expect(await screen.findByRole('heading', { name: '문의를 찾을 수 없어요' })).toBeVisible();
    await feed.goStale();
    expect(reads(calls)).toBe(2);
  });

  // Whichever way the member came to it (notification-inbox.md NI-R19).
  it('marks its notifications read up to what it shows, and again with a new answer', async () => {
    const late = { ...answer, createdAt: at(1) };
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('WAITING_USER', late)] });
    const feed = await open(fakeFeed(1));
    const seen = (minute: number) => [
      { target: { type: 'SUPPORT_TICKET', id: 't1' }, through: at(minute) },
    ];
    await waitFor(() => expect(feed.markSeen.mock.calls).toEqual([seen(0)]));
    await arrive(feed);
    await screen.findByText('운영팀 답변');
    await waitFor(() => expect(feed.markSeen.mock.calls).toEqual([seen(0), seen(1)]));
  });

  it('leaves nothing of a deleted inquiry in the tab', async () => {
    act(() => tellSession(signedIn() as Parameters<typeof tellSession>[0]));
    stubBff({ [DETAIL]: [inquiry('OPEN'), refused(404, 'SUPPORT_TICKET_NOT_FOUND')] });
    const feed = await open();
    expect(recall(inquiryKeep('t1'))).toBeDefined();
    await feed.goStale();
    expect(await screen.findByRole('heading', { name: '문의를 찾을 수 없어요' })).toBeVisible();
    expect(recall(inquiryKeep('t1'))).toBeUndefined();
  });

  it('goes to the login that comes back once the session ended', async () => {
    stubBff({
      [DETAIL]: [inquiry('OPEN'), refused(401, 'AUTH_SESSION_INVALID')],
      [SESSION]: [ok({ status: 'unauthenticated' })],
    });
    const feed = await open();
    await feed.goStale();
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsupport%2Finquiries%2Ft1'),
    );
  });

  it('takes no one out of the next page with an answer that comes after they left', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof refused>>();
    stubBff({
      [DETAIL]: [inquiry('OPEN'), slow.promise],
      [SESSION]: [ok({ status: 'unauthenticated' })],
    });
    const feed = fakeFeed();
    const { unmount } = render(<InquiryDetailPageClient id="t1" justSent={false} />, {
      wrapper: feed.wrapper,
    });
    await screen.findByText('처음 글');
    await waitFor(() => expect(feed.listening()).toBeGreaterThan(0));
    await feed.goStale();
    unmount();
    expect(feed.listening()).toBe(0);
    await act(async () => slow.resolve(refused(401, 'AUTH_SESSION_INVALID')));
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('writing in an inquiry left open', () => {
  it('keeps the box, its words and the focus when an answer arrives', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered()] });
    const feed = await open();
    write('쓰던 글');
    const before = box();
    await arrive(feed);
    await screen.findByText('운영팀 답변');
    expect(box()).toBe(before);
    expect(before).toHaveValue('쓰던 글');
    expect(before).toHaveFocus();
  });

  it('keeps the box where it is on the screen, and scrolls for no one who is not writing', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('OPEN', answer), answered()] });
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    const feed = await open();
    await arrive(feed);
    await screen.findByText('운영팀 답변');
    expect(scrollBy).not.toHaveBeenCalled();
    write('쓰던 글');
    // What comes above the box moves it down.
    box().getBoundingClientRect = () =>
      ({ top: screen.queryByText('확인 필요') ? 520 : 300 }) as DOMRect;
    await feed.goStale();
    expect(scrollBy).toHaveBeenCalledWith({ top: 220, behavior: 'instant' });
  });

  it('keeps the words in the same box when the inquiry closes, and goes on in a new one', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('CLOSED', answer)] });
    const feed = await open();
    write('쓰던 글');
    const before = box();
    await arrive(feed);
    expect(await screen.findByText('닫힘')).toBeVisible();
    expect(box()).toBe(before);
    expect(before).toHaveValue('쓰던 글');
    expect(before).toHaveFocus();
    expect(before).toHaveAccessibleDescription('문의가 닫혀서 보낼 수 없어요.');
    expect(screen.queryByRole('button', { name: '보내기' })).toBeNull();
    // Emptied by hand it is still their box, not the locked one.
    fireEvent.change(before, { target: { value: '' } });
    expect(box()).toBe(before);
    fireEvent.change(before, { target: { value: '이어서' } });
    fireEvent.click(screen.getByRole('button', { name: '새 문의로 이어 쓰기' }));
    expect(router.push).toHaveBeenCalledWith('/support/inquiries/new?category=SEASON');
  });

  it('locks an empty box when the inquiry closes', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('CLOSED')] });
    const feed = await open();
    await arrive(feed);
    expect(await screen.findByText('닫힌 문의라 더 쓸 수 없어요.')).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps an empty box that has the focus when the inquiry closes', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('CLOSED')] });
    const feed = await open();
    const before = box();
    before.focus();
    // Another window took the focus; the box has it again when the member comes back.
    fireEvent.blur(before);
    await arrive(feed);
    await screen.findByText('닫힘');
    expect(box()).toBe(before);
    expect(before).toHaveFocus();
    expect(before).toHaveAccessibleDescription('문의가 닫혀서 보낼 수 없어요.');
  });

  it('locks an empty box the focus has left', async () => {
    stubBff({ [DETAIL]: [inquiry('OPEN'), inquiry('CLOSED')] });
    const feed = await open();
    act(() => box().focus());
    act(() => box().blur());
    await arrive(feed);
    expect(await screen.findByText('닫힌 문의라 더 쓸 수 없어요.')).toBeVisible();
  });

  // Seen once in use (2026-12-28): a locked box without the words that were being written.
  it('keeps what is written while the one before it is sent, also when the inquiry closes then', async () => {
    const answers = Promise.withResolvers<ReturnType<typeof ok>>();
    const sent = message('m2', '보낸 글');
    const calls = stubBff({
      [DETAIL]: [inquiry('OPEN'), inquiry('CLOSED', sent)],
      [REPLY]: [answers.promise],
    });
    const feed = await open();
    write('보낸 글\n');
    send();
    write('보낸 글\n이어 쓰는 글');
    await act(async () =>
      answers.resolve(ok({ ticket: ticket('WAITING_OPERATOR'), message: sent })),
    );
    expect(await screen.findByText('보낸 글')).toBeVisible();
    expect(calls.find(({ call }) => call === REPLY)?.body).toEqual({ body: '보낸 글' });
    expect(box()).toHaveValue('이어 쓰는 글');
    expect(box()).toHaveFocus();

    act(() => box().blur());
    await arrive(feed);
    expect(await screen.findByText('닫힘')).toBeVisible();
    expect(box()).toHaveValue('이어 쓰는 글');
  });

  it('keeps what is written instead of the words on their way', async () => {
    const answers = Promise.withResolvers<ReturnType<typeof ok>>();
    const sent = message('m2', '보낸 글');
    stubBff({ [DETAIL]: [inquiry('OPEN')], [REPLY]: [answers.promise] });
    await open();
    write('보낸 글');
    send();
    write('다시 쓴 글');
    await act(async () =>
      answers.resolve(ok({ ticket: ticket('WAITING_OPERATOR'), message: sent })),
    );
    expect(await screen.findByText('보낸 글')).toBeVisible();
    expect(box()).toHaveValue('다시 쓴 글');
  });

  it('keeps what was just sent when an older read answers after it', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof inquiry>>();
    const sent = message('m2', '더');
    const calls = stubBff({
      [DETAIL]: [inquiry('OPEN'), slow.promise, inquiry('WAITING_OPERATOR', sent, answer)],
      [REPLY]: [ok({ ticket: ticket('WAITING_OPERATOR'), message: sent })],
    });
    const feed = await open();
    await arrive(feed);
    write('더');
    send();
    await screen.findByText('더', { selector: 'li p' });
    expect(box()).toHaveValue('');
    await act(async () => slow.resolve(inquiry('OPEN')));
    expect(screen.getByText('더', { selector: 'li p' })).toBeVisible();
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    expect(screen.getAllByText('더', { selector: 'li p' })).toHaveLength(1);
    expect(reads(calls)).toBe(3);
  });

  it('waits with the read until the sending is done', async () => {
    const sending = Promise.withResolvers<ReturnType<typeof ok>>();
    const slow = Promise.withResolvers<ReturnType<typeof inquiry>>();
    const sent = message('m2', '더');
    const calls = stubBff({
      [DETAIL]: [inquiry('OPEN'), slow.promise],
      [REPLY]: [sending.promise],
    });
    const feed = await open();
    write('더');
    send();
    await arrive(feed);
    expect(reads(calls)).toBe(1);
    await act(async () =>
      sending.resolve(ok({ ticket: ticket('WAITING_OPERATOR'), message: sent })),
    );
    const own = screen.getByText('더', { selector: 'li p' }).closest('li');
    await waitFor(() => expect(own).toHaveFocus());
    await act(async () => slow.resolve(inquiry('WAITING_USER', sent, answer)));
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    // The follow-up keeps the focus it was given, though it is no longer the last.
    expect(own).toHaveAttribute('tabindex', '-1');
    expect(own).toHaveFocus();
    expect(reads(calls)).toBe(2);
  });
});

describe('a sending that failed in an inquiry left open', () => {
  it('shows what came meanwhile and keeps what was written', async () => {
    const sending = Promise.withResolvers<ReturnType<typeof refused>>();
    stubBff({ [DETAIL]: [inquiry('OPEN'), answered()], [REPLY]: [sending.promise] });
    const feed = await open();
    write('더');
    send();
    await arrive(feed);
    await act(async () => sending.resolve(refused(500, 'INTERNAL')));
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    expect(screen.getByText('추가 문의를 보내지 못했어요')).toBeVisible();
    expect(box()).toHaveValue('더');
  });

  it('tells of the answer that closed the inquiry before it was sent, once', async () => {
    const calls = stubBff({
      [DETAIL]: [inquiry('OPEN'), inquiry('CLOSED', answer)],
      [REPLY]: [refused(409, 'SUPPORT_TICKET_CLOSED')],
    });
    const feed = await open();
    write('더');
    send();
    const item = await itemOf('운영팀 답변');
    expect(heard()).toContain('새 답변이 왔어요. 문의가 닫혔어요.');
    place(item, below);
    expect(way()).toBeVisible();
    const line = screen.getByText('새 답변이 왔어요. 문의가 닫혔어요.');
    await arrive(feed);
    expect(reads(calls)).toBe(3);
    expect(screen.getByText('새 답변이 왔어요. 문의가 닫혔어요.')).toBe(line);
    expect(box()).toHaveValue('더');
  });
});

describe('without the notifications', () => {
  const show = (state: DocumentVisibilityState) =>
    act(async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    });
  afterEach(() => vi.restoreAllMocks());

  it('reads again for a suspended member who comes back to the tab, and never behind it', async () => {
    sessionIs({ status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' });
    const calls = stubBff({ [DETAIL]: [inquiry('OPEN'), answered()] });
    const feed = fakeFeed();
    render(<InquiryDetailPageClient id="t1" justSent={false} />, { wrapper: feed.wrapper });
    await screen.findByText('처음 글');
    expect(feed.follow).not.toHaveBeenCalled();
    await show('hidden');
    expect(reads(calls)).toBe(1);
    await show('visible');
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
    expect(reads(calls)).toBe(2);
  });

  it('shows a suspended member the answer their own follow-up came after', async () => {
    sessionIs({ status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' });
    const sent = message('m2', '더');
    stubBff({
      [DETAIL]: [inquiry('OPEN'), inquiry('WAITING_OPERATOR', answer, sent)],
      [REPLY]: [ok({ ticket: ticket('WAITING_OPERATOR'), message: sent })],
    });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    await screen.findByText('처음 글');
    write('더');
    send();
    expect(await screen.findByText('운영팀 답변')).toBeVisible();
  });
});

describe('the list beside an inquiry left open', () => {
  /** The inquiry in the page of the member's inquiries, as its route's layout puts it. */
  async function openBeside() {
    const feed = fakeFeed();
    render(
      <InquiriesPageClient openId="t1">
        <InquiryDetailPageClient id="t1" justSent={false} />
      </InquiriesPageClient>,
      { wrapper: feed.wrapper },
    );
    await screen.findByText('처음 글');
    await waitFor(() => expect(feed.listening()).toBeGreaterThan(1));
    return feed;
  }
  const page = (...items: SupportTicketResponse[]) =>
    ok({ items, pageInfo: { hasNextPage: false, nextCursor: null } });
  const rows = () =>
    within(screen.getByRole('region', { name: '내 문의' })).getAllByRole('link', {
      name: /문의 t/,
    });

  beforeEach(() =>
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );

  it('changes with the inquiry, and with an answer to another one in it', async () => {
    const calls = stubBff({
      [LIST]: [
        page(ticket('OPEN'), ticket('OPEN', 't2')),
        page(ticket('WAITING_USER'), ticket('OPEN', 't2')),
        page(ticket('WAITING_USER', 't2'), ticket('WAITING_USER')),
      ],
      [CLOSED_LIST]: [page(), page(), page()],
      [DETAIL]: [inquiry('OPEN'), answered()],
    });
    const feed = await openBeside();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await arrive(feed);
    await waitFor(() => expect(rows()[0]).toHaveTextContent('확인 필요'));
    await arrive(feed, 't2');
    await waitFor(() => expect(rows()[0]).toHaveTextContent(/문의 t2.*확인 필요/));
    expect(reads(calls)).toBe(2);
  });

  it('keeps the talk and what is being written while a closed one is deleted beside it', async () => {
    const calls = stubBff({
      [LIST]: [page(ticket('OPEN')), page(ticket('OPEN'))],
      [CLOSED_LIST]: [page(ticket('CLOSED', 't2')), page()],
      [DETAIL]: [inquiry('OPEN')],
      'POST /api/support/tickets/hide': [ok({ hiddenCount: 1 })],
    });
    await openBeside();
    await waitFor(() => expect(rows()).toHaveLength(2));
    write('쓰던 글');
    const writing = box();
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    press('지우기');
    fireEvent.click(screen.getByRole('checkbox', { name: /문의 t2/ }));
    press('1건 지우기');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: '지우기' }),
    );
    await waitFor(() => expect(screen.queryByText('문의 t2')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(box()).toBe(writing);
    expect(writing).toHaveValue('쓰던 글');
    expect(screen.getByText('처음 글')).toBeVisible();
    expect(reads(calls)).toBe(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows this inquiry's state when the list itself could not be read again", async () => {
    stubBff({
      [LIST]: [page(ticket('OPEN')), offline],
      [CLOSED_LIST]: [page(), page()],
      [DETAIL]: [inquiry('OPEN'), answered()],
    });
    const feed = await openBeside();
    await waitFor(() => expect(rows()).toHaveLength(1));
    await arrive(feed);
    await waitFor(() => expect(rows()[0]).toHaveTextContent('확인 필요'));
  });
});
