import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import { showSessionEnd } from '../../client/session-end';
import { ticketClosed, ticketOpen } from '../../ui/__stories__/support-fixtures';
import { IDLE_TIMEOUT_MS, SessionEndNotice } from '../console/SessionEndNotice';
import { noteOwnTicketChange, takeListIsOld, ticketIsOld } from './ticket-changes';
import type { TicketDetail } from './ticket-view';
import { TicketScreen } from './TicketScreen';

// An open inquiry (backoffice-web README §10): it asks every ten seconds whether it moved, reads itself again only then,
// and nothing goes out over a message the operator was not told about (support-communication.md SC-R2).

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/support',
  useSearchParams: () => new URLSearchParams(),
}));

const { id: ID, statusChangedAt: START } = ticketOpen.ticket;
const at = (seconds: number) => new Date(Date.parse(START) + seconds * 1_000).toISOString();
const after = (posts: readonly string[], ticket: Partial<TicketDetail['ticket']> = {}) => ({
  ticket: {
    ...ticketOpen.ticket,
    status: 'WAITING_OPERATOR' as const,
    statusChangedAt: at(posts.length),
    ...ticket,
  },
  messages: [
    ...ticketOpen.messages,
    ...posts.map((body, index) => ({
      ...ticketOpen.messages[0]!,
      id: `later-${index}`,
      body,
      createdAt: at(index + 1),
    })),
  ],
});

/** The inquiry as the API has it now, and what every path answered. */
let now: TicketDetail;
let refusals: Partial<Record<string, readonly [number, string]>>;
let held: (() => void) | null;
let holdPath: string | null;
const calls: string[] = [];
const bodies: Record<string, unknown>[] = [];
const fetchFake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input).replace(`/api/support/tickets/${ID}/`, '');
  calls.push(path);
  if (holdPath === path) await new Promise<void>((resolve) => (held = resolve));
  const refusal = refusals[path];
  if (refusal) return Response.json({ error: { code: refusal[1] } }, { status: refusal[0] });
  if (path === 'state')
    return Response.json({
      status: now.ticket.status,
      statusChangedAt: now.ticket.statusChangedAt,
    });
  if (path === 'latest' || path === 'read') return Response.json(now);
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  bodies.push(body);
  if (body.expectedStatusChangedAt !== now.ticket.statusChangedAt)
    return Response.json({ error: { code: 'conflict' } }, { status: 409 });
  return Response.json({
    ticketId: ID,
    status: body.status,
    closedAt: null,
    statusChangedAt: at(90),
  });
});

/** An answer whose connection is lost after its headers. */
const brokenOff = () =>
  new Response(
    new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) }),
    { status: 200 },
  );

let visibility: DocumentVisibilityState;
const setVisibility = (state: DocumentVisibilityState) => {
  visibility = state;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1_000));
const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });

const show = (detail: TicketDetail = ticketOpen, canReply = true) =>
  render(
    <TicketScreen detail={detail} canReply={canReply} canDecideAppeal operatorName="문의 담당" />,
  );
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const press = (name: string | RegExp) => user.click(button(name)!);
const answer = () => screen.getByRole('textbox', { name: '회원에게 보낼 답변' });
const later = () => {
  const card = screen.queryByRole('region', { name: '답변과 추가 문의' });
  return card ? within(card).getAllByRole('listitem') : [];
};
const told = () => screen.getAllByRole('status').map((region) => region.textContent);
const count = (path: string) => calls.filter((call) => call === path).length;

beforeEach(() => {
  vi.useFakeTimers();
  // Testing Library knows only Jest's fake clock: without this it waits for a timer nobody advances.
  vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  vi.stubGlobal('fetch', fetchFake);
  window.scrollBy = vi.fn() as typeof window.scrollBy;
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  now = ticketOpen;
  refusals = {};
  held = null;
  holdPath = null;
});
afterEach(() => {
  act(() => showSessionEnd(null));
  vi.useRealTimers();
  vi.restoreAllMocks();
  calls.length = 0;
  bodies.length = 0;
  router.refresh.mockReset();
  noteOwnTicketChange(ID, '1970-01-01T00:00:00Z');
  takeListIsOld();
});

describe('the check', () => {
  it('asks every ten seconds and reads the inquiry only once it moved', async () => {
    show();
    await pass(9);
    expect(calls).toEqual([]);
    await pass(21);
    expect(calls).toEqual(['state', 'state', 'state']);

    now = after(['지금은 보입니다.']);
    await pass(10);
    expect(calls.slice(3)).toEqual(['state', 'latest']);
    expect(later()[0]).toHaveTextContent('지금은 보입니다.');
    expect(later()[0]).toHaveTextContent('새 글');
    expect(told()).toContain('새 글이 1건 있습니다.');
    await pass(20);
    expect(count('latest')).toBe(1);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('rests in a hidden tab and asks at once when it is seen again', async () => {
    show();
    setVisibility('hidden');
    await pass(60);
    expect(calls).toEqual([]);
    now = after(['돌아오기 전에 쓴 글']);
    setVisibility('visible');
    await pass(0);
    expect(calls).toEqual(['state', 'latest']);
    expect(later()).toHaveLength(1);
  });

  it('waits longer after each failure, says so from the second, and keeps the screen and the answer', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    refusals.state = [502, 'upstream_unavailable'];
    await pass(10);
    expect(count('state')).toBe(1);
    expect(screen.queryByText(/확인하지 못하고 있습니다/u)).toBeNull();
    await pass(19);
    expect(count('state')).toBe(1);
    await pass(1);
    expect(count('state')).toBe(2);
    expect(told()).toContain('새 글을 확인하지 못하고 있습니다. 새로고침을 누르세요.');
    await pass(40);
    expect(count('state')).toBe(3);
    await pass(60);
    expect(count('state')).toBe(4);
    await pass(60);
    expect(count('state')).toBe(5);
    expect(answer()).toHaveValue('확인하고 있습니다.');

    refusals = {};
    await pass(60);
    expect(screen.queryByText(/확인하지 못하고 있습니다/u)).toBeNull();
    await pass(10);
    expect(count('state')).toBe(7);
  });

  it('keeps the screen and the answer when the read after it fails, and reads at the next one', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    now = after(['지금은 보입니다.']);
    refusals.latest = [502, 'upstream_unavailable'];
    await pass(10);
    expect(count('latest')).toBe(1);
    expect(later()).toHaveLength(0);
    expect(answer()).toHaveValue('확인하고 있습니다.');
    refusals = {};
    await pass(20);
    expect(later()).toHaveLength(1);
    expect(answer()).toHaveValue('확인하고 있습니다.');
  });

  it('stops once the session has ended, and goes on when it lives again', async () => {
    show();
    act(() => showSessionEnd('idle'));
    await pass(120);
    expect(calls).toEqual([]);
    act(() => showSessionEnd(null));
    await pass(10);
    expect(calls).toEqual(['state']);
  });

  it('leaves an unattended console to end after 15 minutes, though it read a new message meanwhile (OA-R3)', async () => {
    render(
      <>
        <SessionEndNotice idleRemainingMs={IDLE_TIMEOUT_MS} absoluteRemainingMs={8 * 3_600_000} />
        <TicketScreen detail={ticketOpen} canReply canDecideAppeal operatorName="문의 담당" />
      </>,
    );
    await pass(10 * 60);
    now = after(['자리를 비운 사이에 쓴 글']);
    await pass(5 * 60 - 1);
    expect(later()).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    await pass(1);
    expect(screen.getByRole('alert')).toHaveTextContent('15분 동안 활동이 없어 접속이 끝났습니다.');
    const asked = calls.length;
    await pass(10 * 60);
    expect(calls).toHaveLength(asked);
  });

  it('draws nothing that comes after the session ended', async () => {
    show();
    now = after(['접속이 끝난 뒤에 온 글']);
    holdPath = 'latest';
    await pass(10);
    act(() => showSessionEnd('idle'));
    await act(async () => held!());
    expect(later()).toHaveLength(0);
  });

  it.each([
    [404, 'not_found'],
    [401, 'session_expired'],
    [403, 'permission_denied'],
  ])('stops when asking again cannot help (%s %s)', async (status, code) => {
    show();
    refusals.state = [status, code];
    await pass(10);
    expect(screen.getAllByText(/새 글을 확인하지 못하고 있습니다/u)[0]).toBeVisible();
    await pass(300);
    expect(calls).toEqual(['state']);
    expect(answer()).toBeVisible();
  });

  it('goes on after an answer that broke off', async () => {
    show();
    fetchFake.mockImplementationOnce(async () => brokenOff());
    await pass(10);
    expect(calls).toEqual([]);
    fetchFake.mockImplementationOnce(async () => brokenOff());
    await pass(20);
    expect(screen.getAllByText(/새 글을 확인하지 못하고 있습니다/u)[0]).toBeVisible();
    now = after(['지금은 보입니다.']);
    await pass(40);
    expect(later()).toHaveLength(1);
    expect(screen.queryByText(/새 글을 확인하지 못하고 있습니다/u)).toBeNull();
  });

  it('leaves a closed inquiry alone: nothing changes it any more', async () => {
    show(ticketClosed);
    await pass(60);
    expect(calls).toEqual([]);
  });

  it('rests while a confirmation is open or an answer goes out', async () => {
    show();
    await press('답변 없이 닫기');
    await pass(60);
    expect(calls).toEqual([]);
    await press('취소');
    await user.type(answer(), '확인하고 있습니다.');
    holdPath = 'replies';
    await press('답변 보내기');
    const before = count('state');
    await pass(60);
    expect(count('state')).toBe(before);
    await act(async () => held!());
    expect(screen.getByText(/답변을 보냈습니다/u)).toBeVisible();
  });

  it('leaves the page the browser kept, and the list, to be read again', async () => {
    show();
    now = after(['지금은 보입니다.']);
    await pass(10);
    expect(ticketIsOld(ID, START)).toBe(true);
    expect(takeListIsOld()).toBe(true);
  });
});

describe('a message that arrived on its own', () => {
  const arrive = async (...posts: string[]) => {
    now = after(posts);
    await pass(10);
  };

  it('holds the answer back once, and the next press sends it over what is shown now', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    await arrive('지금은 보입니다.');
    await press('답변 보내기');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('문의에 새 내용이 있어 보내지 않았습니다');
    expect(alert).toHaveFocus();
    expect(bodies).toEqual([]);
    expect(answer()).toHaveValue('확인하고 있습니다.');

    await press('답변 보내기');
    expect(bodies).toEqual([
      expect.objectContaining({ body: '확인하고 있습니다.', expectedStatusChangedAt: at(1) }),
    ]);
    expect(screen.getByText(/답변을 보냈습니다/u)).toBeVisible();
    expect(screen.queryByText('새 글')).toBeNull();
  });

  it('is seen once the operator goes to it', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    await arrive('첫째', '둘째');
    await press('새 글 2건 보기');
    expect(later()[0]).toHaveFocus();
    expect(button(/새 글 .*보기/u)).toBeNull();
    await press('답변 보내기');
    expect(bodies).toHaveLength(1);
  });

  it('is seen when an answer is begun under it, but not when one was being written', async () => {
    show();
    await arrive('첫째');
    await user.type(answer(), '확인');
    expect(button(/새 글 .*보기/u)).toBeNull();

    await arrive('첫째', '둘째');
    expect(button('새 글 1건 보기')).toBeVisible();
    await user.clear(answer());
    await user.type(answer(), '다시 확인');
    expect(button('새 글 1건 보기')).toBeVisible();
    await press('답변 보내기');
    expect(bodies).toEqual([]);
  });

  it.each(['답변 없이 해결', '답변 없이 닫기'])('holds %s back too', async (name) => {
    show();
    await arrive('지금은 보입니다.');
    await press(name);
    expect(screen.getByRole('alert')).toHaveTextContent('처리하지 않았습니다');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(bodies).toEqual([]);
  });

  it('that came while the confirmation was open is refused by the API and then shown', async () => {
    show();
    await press('답변 없이 닫기');
    now = after(['닫기 전에 온 글']);
    await press('문의 닫기');
    expect(bodies).toEqual([expect.objectContaining({ expectedStatusChangedAt: START })]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(count('read')).toBe(1);
    expect(later()[0]).toHaveTextContent('닫기 전에 온 글');
  });

  it('is counted without the answers this screen sent', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    await press('답변 보내기');
    const [inquiry] = ticketOpen.messages;
    now = {
      ticket: { ...ticketOpen.ticket, status: 'WAITING_OPERATOR', statusChangedAt: at(95) },
      messages: [
        inquiry!,
        {
          id: 'saved',
          senderType: 'OPERATOR',
          operatorDisplayName: '문의 담당',
          body: '확인하고 있습니다.',
          createdAt: at(90),
        },
        { ...inquiry!, id: 'thanks', body: '고맙습니다.', createdAt: at(95) },
      ],
    };
    await pass(10);
    expect(later()).toHaveLength(2);
    expect(button('새 글 1건 보기')).toBeVisible();
    expect(later()[0]).not.toHaveTextContent('새 글');
    expect(later()[1]).toHaveTextContent('새 글');
  });

  it('may be a change without a text: another operator resolved the inquiry', async () => {
    show();
    now = after([], { status: 'RESOLVED', statusChangedAt: at(5) });
    await pass(10);
    expect(told()).toContain('문의 상태가 바뀌었습니다.');
    await press('바뀐 상태 보기');
    expect(screen.getByText('해결', { selector: 'span' })).toBeVisible();
    expect(button('답변 없이 해결')).toBeNull();
  });

  it('shows to an operator who only reads, with nothing to press', async () => {
    show(ticketOpen, false);
    await arrive('지금은 보입니다.');
    expect(later()).toHaveLength(1);
    expect(told()).toContain('새 글이 1건 있습니다.');
    expect(button(/새 글 .*보기/u)).toBeNull();
  });

  it('leaves the answer where it was on the screen while it is written', async () => {
    show();
    await user.type(answer(), '확인');
    const box = vi.spyOn(answer(), 'getBoundingClientRect');
    box.mockReturnValueOnce({ top: 300 } as DOMRect).mockReturnValue({ top: 420 } as DOMRect);
    await arrive('지금은 보입니다.');
    expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 120, behavior: 'instant' });
    expect(answer()).toHaveFocus();
  });
});

describe('the withdrawal over a message that came on its own', () => {
  const asked = { relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID };

  it('is held back once, and opens its window at the next press', async () => {
    now = { ...ticketOpen, ticket: { ...ticketOpen.ticket, ...asked } };
    render(
      <TicketScreen
        detail={now}
        canReply={false}
        canDecideAppeal={false}
        canRunWithdrawal
        operatorName="문의 담당"
      />,
    );
    now = after(['다시 생각해 보겠습니다.'], asked);
    await pass(10);
    expect(later()).toHaveLength(1);

    await press('탈퇴 실행하기');
    expect(screen.getByRole('alert')).toHaveTextContent('새 내용이 있어 실행하지 않았습니다');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await press('탈퇴 실행하기');
    expect(screen.getByRole('alertdialog', { name: '회원 탈퇴 실행' })).toBeVisible();
  });
});

describe('a page the browser kept, read again on its own', () => {
  const page = (detail: TicketDetail) => (
    <TicketScreen detail={detail} canReply canDecideAppeal operatorName="문의 담당" />
  );

  it('holds the answer back over the message it brings', async () => {
    const { rerender } = render(page(ticketOpen));
    await user.type(answer(), '확인하고 있습니다.');
    now = after(['지금은 보입니다.']);
    rerender(page(now));
    expect(later()[0]).toHaveTextContent('새 글');
    expect(button('새 글 1건 보기')).toBeVisible();
    expect(told()).toContain('새 글이 1건 있습니다.');
    await press('답변 보내기');
    expect(bodies).toEqual([]);
    expect(answer()).toHaveValue('확인하고 있습니다.');
  });

  it('closes nothing over a message that came under the open confirmation', async () => {
    const { rerender } = render(page(ticketOpen));
    await press('답변 없이 닫기');
    now = after(['지금은 보입니다.']);
    rerender(page(now));
    await press('문의 닫기');
    expect(bodies).toEqual([]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('새 내용이 있어 처리하지 않았습니다');
    expect(screen.getByRole('alert')).toHaveFocus();
  });

  it('brings back an answer sent from this tab without calling it new', async () => {
    const first = render(page(ticketOpen));
    await user.type(answer(), '확인하고 있습니다.');
    await press('답변 보내기');
    first.unmount();
    const { rerender } = render(page(ticketOpen));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    rerender(page(after(['확인하고 있습니다.'], { statusChangedAt: at(90) })));
    expect(later()).toHaveLength(1);
    expect(screen.queryByText('새 글')).toBeNull();
    expect(button(/보기$/u)).toBeNull();
  });

  describe('with an answer sent from this tab and a message after it', () => {
    const [inquiry] = ticketOpen.messages;
    const thanked: TicketDetail = {
      ticket: { ...ticketOpen.ticket, status: 'WAITING_OPERATOR', statusChangedAt: at(95) },
      messages: [
        inquiry!,
        { ...inquiry!, id: 'before', body: '답변 전에 쓴 글', createdAt: at(50) },
        {
          id: 'saved',
          senderType: 'OPERATOR',
          operatorDisplayName: '문의 담당',
          body: '확인하고 있습니다.',
          createdAt: at(90),
        },
        { ...inquiry!, id: 'thanks', body: '고맙습니다.', createdAt: at(95) },
      ],
    };
    /** Answers, leaves, and comes back to the page the browser kept. */
    const comeBack = async () => {
      const first = render(page(ticketOpen));
      await user.type(answer(), '확인하고 있습니다.');
      await press('답변 보내기');
      first.unmount();
      return render(page(ticketOpen));
    };

    it('counts only the message, and still holds the next answer back once', async () => {
      const { rerender } = await comeBack();
      await user.type(answer(), '더 궁금한 점이 있나요?');
      now = thanked;
      rerender(page(now));
      expect(told()).toContain('새 글이 1건 있습니다.');
      expect(button('새 글 1건 보기')).toBeVisible();
      expect(later()).toHaveLength(3);
      expect(later()[0]).not.toHaveTextContent('새 글');
      expect(later()[1]).not.toHaveTextContent('새 글');
      expect(later()[2]).toHaveTextContent('새 글');
      expect(answer()).toHaveFocus();

      await press('답변 보내기');
      expect(bodies).toHaveLength(1);
      expect(answer()).toHaveValue('더 궁금한 점이 있나요?');
      await press('답변 보내기');
      expect(bodies).toHaveLength(2);
    });

    it('goes to the message, not to the answer', async () => {
      const { rerender } = await comeBack();
      rerender(page(thanked));
      await press('새 글 1건 보기');
      expect(later()[2]).toHaveFocus();
    });

    it('counts an answer of another operator that came after it', async () => {
      const { rerender } = await comeBack();
      const theirs = {
        id: 'theirs',
        senderType: 'OPERATOR' as const,
        operatorDisplayName: '다른 담당',
        body: '제가 이어서 답합니다.',
        createdAt: at(97),
      };
      rerender(
        page({
          ticket: { ...thanked.ticket, statusChangedAt: at(97) },
          messages: [...thanked.messages, theirs],
        }),
      );
      expect(button('새 글 2건 보기')).toBeVisible();
    });
  });
});

describe('the refresh button', () => {
  it('reads the inquiry once for the operator, who has seen what it brings', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    now = after(['지금은 보입니다.']);
    await press('새로고침');
    expect(calls).toEqual(['read']);
    expect(later()[0]).toHaveTextContent('새 글');
    expect(told()).toContain('새 글이 1건 있습니다.');
    expect(answer()).toHaveValue('확인하고 있습니다.');
    await press('답변 보내기');
    expect(bodies).toHaveLength(1);
  });

  it('says when there is nothing new, and when the read failed', async () => {
    show();
    await press('새로고침');
    expect(told()).toContain('새 글이 없습니다.');
    refusals.read = [502, 'upstream_unavailable'];
    await press('새로고침');
    expect(told()).toContain('다시 읽지 못했습니다. 잠시 뒤 새로고침을 누르세요.');
    expect(screen.getByRole('group', { name: '문의 본문' })).toBeVisible();
    refusals = {};
    await press('새로고침');
    expect(screen.queryByText(/다시 읽지 못했습니다/u)).toBeNull();
    expect(button('새로고침')).toHaveFocus();
  });

  it('lets the operator go on when the answer broke off', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    fetchFake.mockImplementationOnce(async () => brokenOff());
    await press('새로고침');
    expect(told()).toContain('다시 읽지 못했습니다. 잠시 뒤 새로고침을 누르세요.');
    await user.type(answer(), ' 잠시만요.');
    expect(answer()).toHaveValue('확인하고 있습니다. 잠시만요.');
    await press('답변 보내기');
    expect(bodies).toHaveLength(1);
  });

  it('does not say there is nothing new over a message the operator did not go to', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    now = after(['지금은 보입니다.']);
    await pass(10);
    await press('새로고침');
    expect(told()).toContain('새 글이 1건 있습니다.');
    expect(told()).not.toContain('새 글이 없습니다.');
    expect(button('새 글 1건 보기')).toBeVisible();
  });

  it('keeps holding the answer back over a message that came on its own before', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    now = after(['첫째']);
    await pass(10);
    now = after(['첫째', '둘째']);
    await press('새로고침');
    expect(told()).toContain('새 글이 2건 있습니다.');
    await press('답변 보내기');
    expect(bodies).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent('문의에 새 내용이 있어 보내지 않았습니다');
    await press('답변 보내기');
    expect(bodies).toHaveLength(1);
  });

  it('shows how many messages wait when it brings one more, and goes to the first', async () => {
    show();
    await user.type(answer(), '확인하고 있습니다.');
    now = after(['첫째']);
    await pass(10);
    now = after(['첫째', '둘째']);
    await press('새로고침');
    await press('새 글 2건 보기');
    expect(later()[0]).toHaveFocus();
  });

  it('draws no older read over what the page brought while it was on its way', async () => {
    const page = (detail: TicketDetail) => (
      <TicketScreen detail={detail} canReply canDecideAppeal operatorName="문의 담당" />
    );
    const { rerender } = render(page(ticketOpen));
    const older = after(['첫째']);
    const newer = after(['첫째', '둘째']);
    fetchFake.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (held = resolve));
      return Response.json(older);
    });
    await press('새로고침');
    rerender(page(newer));
    await act(async () => held!());
    expect(later()).toHaveLength(2);
    expect(told()).toContain('새 글이 2건 있습니다.');
    expect(told()).not.toContain('새 글이 없습니다.');
    expect(button('새 글 2건 보기')).toBeVisible();
  });

  it('starts the stopped check again once it can read', async () => {
    show();
    refusals.state = [403, 'permission_denied'];
    await pass(10);
    refusals = {};
    await press('새로고침');
    expect(screen.queryByText(/확인하지 못하고 있습니다/u)).toBeNull();
    await pass(10);
    expect(count('state')).toBe(2);
  });
});
