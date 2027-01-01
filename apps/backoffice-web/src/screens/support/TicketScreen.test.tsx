import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backofficeSupportTicketReplyRequestSchema,
  backofficeSupportTicketResolveRequestSchema,
  restrictedWithdrawalRequestSchema,
} from '@repo/shared/backoffice';
import { measureAppealTicket } from '../../ui/__stories__/appeal-fixtures';
import {
  ticketAppeal,
  ticketClosed,
  ticketOpen,
  ticketResolved,
  ticketWithdrawal,
} from '../../ui/__stories__/support-fixtures';
import { noteTicketChange, takeListIsOld } from './ticket-changes';
import type { TicketDetail } from './ticket-view';
import { TicketScreen } from './TicketScreen';

// One inquiry (backoffice-web README §10): every answer names the state the operator saw, the screen draws the API's
// response without reading the inquiry again, and a refusal reads it again while the written answer stays.

const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const fetchMock = vi.fn<typeof fetch>();

const FIRST = '2026-12-01T01:00:10.000Z';
const SECOND = '2026-12-01T01:02:00.000Z';
const READ = `/api/support/tickets/${ticketOpen.ticket.id}/read`;
/** The inquiry once the member wrote again. */
const newer: TicketDetail = {
  ticket: { ...ticketOpen.ticket, status: 'WAITING_OPERATOR', statusChangedAt: FIRST },
  messages: [
    ...ticketOpen.messages,
    { ...ticketOpen.messages[0]!, id: 'newer', body: '지금은 보입니다.', createdAt: FIRST },
  ],
};

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
  for (const { ticket } of [ticketOpen, ticketAppeal, ticketWithdrawal])
    noteTicketChange(ticket.id, '1970-01-01T00:00:00Z');
  takeListIsOld();
});

const failed = (status: number, code: string) => Response.json({ error: { code } }, { status });
const answered = (status: string, statusChangedAt: string) =>
  Response.json({
    ticketId: ticketOpen.ticket.id,
    status,
    closedAt: status === 'WAITING_USER' ? null : statusChangedAt,
    statusChangedAt,
  });
const sent = (index: number) => {
  const [url, init] = fetchMock.mock.calls[index]!;
  return { url, body: JSON.parse(String(init?.body)) as unknown };
};

const view = (detail: TicketDetail, canReply = true, canDecideAppeal = true) => (
  <TicketScreen
    detail={detail}
    canReply={canReply}
    canDecideAppeal={canDecideAppeal}
    operatorName="문의 담당"
  />
);
const show = (detail: TicketDetail = ticketOpen, canReply = true) => render(view(detail, canReply));

const button = (name: string) => screen.queryByRole('button', { name });
const answer = () => screen.getByRole('textbox', { name: '회원에게 보낼 답변' });
/** The first message, on its own in the inquiry's card. */
const inquiryText = () => screen.getByRole('group', { name: '문의 본문' });
/** What came after it. Without any, its card is not there. */
const thread = () => {
  const later = screen.queryByRole('region', { name: '답변과 추가 문의' });
  return later
    ? within(later)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    : [];
};

describe('what the inquiry shows', () => {
  it('names the operator of a message, and only the word once the name is erased', () => {
    show(ticketResolved);
    expect(inquiryText()).toHaveTextContent(ticketResolved.messages[0]!.body);
    expect(thread()).toHaveLength(3);
    expect(thread()[0]).toMatch(/^운영자 시험 운영자2026-11-28/u);
    expect(thread()[1]).toMatch(/^회원 추가 문의2026-11-30/u);
    expect(thread()[2]).toMatch(/^운영자2026-11-30/u);
    expect(screen.getByRole('heading', { name: ticketResolved.ticket.subject })).toBeVisible();
    expect(screen.getByText(ticketResolved.ticket.relatedEntityId!)).toBeVisible();
  });

  it('keeps the inquiry apart from what came after it, and shows no empty card for that', () => {
    show();
    expect(inquiryText()).toHaveTextContent('결과 화면이 비어 있습니다.');
    expect(screen.queryByRole('region', { name: '답변과 추가 문의' })).toBeNull();
    expect(screen.getByText('받은 때')).toBeVisible();
    expect(screen.queryByText('마지막 글')).toBeNull();
  });

  it('only reads without the permission to answer', () => {
    show(ticketOpen, false);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual([
      '새로고침',
    ]);
    expect(screen.queryByRole('region', { name: '답변' })).toBeNull();
    expect(inquiryText()).toBeVisible();
    expect(thread()).toHaveLength(0);
  });

  it('offers nothing to send on a closed inquiry, and no second resolve on a resolved one', () => {
    const { unmount } = show(ticketClosed);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryAllByRole('button')).toEqual([]);
    unmount();
    show(ticketResolved);
    expect(button('답변 없이 해결')).toBeNull();
    expect(button('답변 없이 닫기')).toBeEnabled();
    expect(answer()).toBeEnabled();
  });
});

describe('an appeal against a measure', () => {
  const waits = '회원이 이어서 쓸 수 있습니다.';

  it('only takes a question to the member here, and leads to where it is decided', async () => {
    fetchMock.mockResolvedValueOnce(answered('WAITING_USER', '2026-12-23T04:00:00.000Z'));
    show(measureAppealTicket);
    expect(screen.queryByLabelText('보낸 뒤 상태')).toBeNull();
    expect(button('답변 없이 해결')).toBeNull();
    expect(button('답변 없이 닫기')).toBeNull();
    expect(screen.getByRole('link', { name: '이의 화면 열기' })).toHaveAttribute(
      'href',
      `/appeals/${measureAppealTicket.ticket.id}`,
    );
    await userEvent.type(answer(), '대화한 날짜를 알려 주세요.');
    await userEvent.click(button('답변 보내기')!);
    await screen.findByText(/답변을 보냈습니다/u);
    expect(sent(0).body).toMatchObject({ status: 'WAITING_USER' });
  });

  it('names the other screen without a link to an operator who cannot decide', () => {
    render(view(measureAppealTicket, true, false));
    expect(screen.getByText(/결정은 이의 화면에서 합니다/u)).toBeVisible();
    expect(screen.queryByRole('link', { name: '이의 화면 열기' })).toBeNull();
  });

  it('is not one against a report result, which is still answered and ended here', () => {
    show(ticketAppeal);
    expect(screen.getByLabelText('보낸 뒤 상태')).toBeEnabled();
    expect(screen.getByText(waits)).toBeVisible();
    expect(button('답변 없이 닫기')).toBeEnabled();
  });
});

describe('an answer', () => {
  it('is drawn from the response, without reading the inquiry again, and the next one names the new state', async () => {
    fetchMock.mockResolvedValueOnce(answered('WAITING_USER', FIRST));
    show();
    expect(button('답변 보내기')).toBeDisabled();
    await userEvent.type(answer(), '  확인하고 있습니다. ');
    await userEvent.click(button('답변 보내기')!);
    const done = await screen.findByText(/답변을 보냈습니다/u);
    await waitFor(() => expect(done.closest('[role="status"]')).toHaveFocus());
    expect(sent(0)).toEqual({
      url: `/api/support/tickets/${ticketOpen.ticket.id}/replies`,
      body: {
        body: '확인하고 있습니다.',
        status: 'WAITING_USER',
        expectedStatusChangedAt: ticketOpen.ticket.statusChangedAt,
      },
    });
    expect(
      backofficeSupportTicketReplyRequestSchema.safeParse(sent(0).body).error?.issues,
    ).toBeUndefined();
    expect(thread()).toHaveLength(1);
    expect(thread()[0]).toBe('운영자 문의 담당2026-12-01 10:00:10 KST확인하고 있습니다.');
    expect(screen.getByText('회원 답 기다림', { selector: 'span' })).toBeVisible();
    expect(answer()).toHaveValue('');

    fetchMock.mockResolvedValueOnce(answered('RESOLVED', SECOND));
    await userEvent.type(answer(), '고쳤습니다.');
    await userEvent.selectOptions(screen.getByLabelText('보낸 뒤 상태'), '해결');
    await userEvent.click(button('답변 보내기')!);
    expect(await screen.findByText(/해결로 바꿨습니다/u)).toBeVisible();
    expect(sent(1).body).toMatchObject({ status: 'RESOLVED', expectedStatusChangedAt: FIRST });
    expect(thread()).toHaveLength(2);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('keeps what is written and reads the inquiry again when it moved since', async () => {
    fetchMock
      .mockResolvedValueOnce(failed(409, 'conflict'))
      .mockResolvedValueOnce(Response.json(newer));
    show();
    await userEvent.type(answer(), '확인하고 있습니다.');
    await userEvent.click(button('답변 보내기')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '문의에 새 내용이 있어 보내지 않았습니다. 바뀐 내용을 확인하세요.',
    );
    await waitFor(() => expect(thread()[0]).toContain('지금은 보입니다.'));
    expect(fetchMock.mock.calls[1]![0]).toBe(READ);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
    expect(answer()).toHaveValue('확인하고 있습니다.');

    fetchMock.mockResolvedValueOnce(answered('WAITING_USER', SECOND));
    await userEvent.click(button('답변 보내기')!);
    expect(await screen.findByText(/답변을 보냈습니다/u)).toBeVisible();
    expect(sent(2).body).toMatchObject({ expectedStatusChangedAt: FIRST });
    expect(thread()).toHaveLength(2);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('sends nothing over the old inquiry while it is read again', async () => {
    let answerRead = (_response: Response) => {};
    fetchMock
      .mockResolvedValueOnce(failed(409, 'conflict'))
      .mockReturnValueOnce(new Promise((resolve) => (answerRead = resolve)));
    show();
    await userEvent.type(answer(), '확인하고 있습니다.');
    await userEvent.click(button('답변 보내기')!);
    await screen.findByRole('alert');
    expect(button('답변 보내기')).toBeDisabled();
    expect(answer()).toHaveAttribute('readonly');
    await act(async () => answerRead(Response.json(newer)));
    await waitFor(() => expect(button('답변 보내기')).toBeEnabled());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the inquiry and the unsent answer on the screen when the read failed', async () => {
    fetchMock
      .mockResolvedValueOnce(failed(409, 'conflict'))
      .mockResolvedValueOnce(failed(502, 'upstream_unavailable'));
    show();
    await userEvent.type(answer(), '확인하고 있습니다.');
    await userEvent.click(button('답변 보내기')!);
    expect(await screen.findByText(/새 내용을 읽지 못했으니 새로고침을 누르세요/u)).toBeVisible();
    expect(inquiryText()).toBeVisible();
    expect(answer()).toHaveValue('확인하고 있습니다.');
    expect(button('새로고침')).toBeEnabled();
  });

  it('keeps an unsent answer readable when another operator closed the inquiry', async () => {
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict')).mockResolvedValueOnce(
      Response.json({
        ...ticketOpen,
        ticket: { ...ticketOpen.ticket, status: 'CLOSED', closedAt: FIRST, statusChangedAt: FIRST },
      }),
    );
    show();
    await userEvent.type(answer(), '확인하고 있습니다.');
    await userEvent.click(button('답변 보내기')!);
    const kept = await screen.findByRole('textbox', { name: '보내지 않은 답변' });
    expect(kept).toHaveValue('확인하고 있습니다.');
    expect(kept).toHaveAttribute('readonly');
    expect(button('답변 보내기')).toBeNull();
  });

  it('shows the inquiry as read once the page is newer than what was sent', async () => {
    fetchMock.mockResolvedValueOnce(answered('WAITING_USER', FIRST));
    const { rerender } = show();
    await userEvent.type(answer(), '확인하고 있습니다.');
    await userEvent.click(button('답변 보내기')!);
    await screen.findByText(/답변을 보냈습니다/u);
    rerender(
      view({
        ticket: { ...ticketOpen.ticket, status: 'WAITING_USER', statusChangedAt: FIRST },
        messages: [
          ...ticketOpen.messages,
          {
            id: 'saved',
            senderType: 'OPERATOR',
            operatorDisplayName: '문의 담당',
            body: '확인하고 있습니다.',
            createdAt: FIRST,
          },
        ],
      }),
    );
    expect(thread()).toHaveLength(1);
  });

  it('asks before leaving with an unsent answer', async () => {
    show();
    await userEvent.type(answer(), '확인');
    await userEvent.click(screen.getByRole('link', { name: '답할 문의 보기' }));
    const dialog = screen.getByRole('alertdialog', { name: '보내지 않은 답변' });
    expect(within(dialog).getByRole('button', { name: '계속 쓰기' })).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: '닫기' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: '보내지 않고 떠나기' }));
    expect(router.push).toHaveBeenCalledWith('/support');
  });
});

describe('closing', () => {
  it('asks first when the answer closes the inquiry, and leaves nothing to send', async () => {
    fetchMock.mockResolvedValueOnce(answered('CLOSED', FIRST));
    show();
    await userEvent.type(answer(), '안내해 드렸습니다.');
    await userEvent.selectOptions(screen.getByLabelText('보낸 뒤 상태'), '닫힘');
    await userEvent.click(button('답변 보내기')!);
    expect(fetchMock).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: '문의 닫기' });
    await userEvent.click(within(dialog).getByRole('button', { name: '보내고 닫기' }));
    expect(await screen.findByText(/답변을 보내고 문의를 닫았습니다/u)).toBeVisible();
    expect(sent(0).body).toMatchObject({ status: 'CLOSED', body: '안내해 드렸습니다.' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(thread()).toHaveLength(1);
  });

  it('closes without an answer only while none is written', async () => {
    fetchMock.mockResolvedValueOnce(answered('CLOSED', FIRST));
    show();
    await userEvent.type(answer(), '쓰다 만 답');
    expect(button('답변 없이 해결')).toBeDisabled();
    expect(button('답변 없이 닫기')).toBeDisabled();
    await userEvent.clear(answer());
    await userEvent.click(button('답변 없이 닫기')!);
    const dialog = screen.getByRole('alertdialog', { name: '문의 닫기' });
    await userEvent.click(within(dialog).getByRole('button', { name: '문의 닫기' }));
    expect(await screen.findByText('문의를 닫았습니다.')).toBeVisible();
    expect(sent(0)).toEqual({
      url: `/api/support/tickets/${ticketOpen.ticket.id}/resolve`,
      body: { status: 'CLOSED', expectedStatusChangedAt: ticketOpen.ticket.statusChangedAt },
    });
    expect(
      backofficeSupportTicketResolveRequestSchema.safeParse(sent(0).body).error?.issues,
    ).toBeUndefined();
    expect(thread()).toHaveLength(0);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('resolves without an answer and without a confirmation', async () => {
    fetchMock.mockResolvedValueOnce(answered('RESOLVED', FIRST));
    show();
    await userEvent.click(button('답변 없이 해결')!);
    expect(await screen.findByText('문의를 해결로 바꿨습니다.')).toBeVisible();
    expect(sent(0).body).toMatchObject({ status: 'RESOLVED' });
    expect(button('답변 없이 해결')).toBeNull();
  });

  it('keeps a failure in the confirmation and a refusal out of it', async () => {
    fetchMock.mockResolvedValueOnce(failed(500, 'internal_error'));
    show();
    await userEvent.click(button('답변 없이 닫기')!);
    const dialog = screen.getByRole('alertdialog', { name: '문의 닫기' });
    await userEvent.click(within(dialog).getByRole('button', { name: '문의 닫기' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('처리하지 못했습니다');
    expect(router.refresh).not.toHaveBeenCalled();
    fetchMock
      .mockResolvedValueOnce(failed(409, 'conflict'))
      .mockResolvedValueOnce(Response.json(newer));
    await userEvent.click(within(dialog).getByRole('button', { name: '문의 닫기' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent('새 내용이 있어 처리하지 않았습니다');
    expect(fetchMock.mock.calls.slice(2).map(([url]) => url)).toEqual([READ]);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe('the withdrawal a restricted member asks for', () => {
  const { ticket } = ticketWithdrawal;
  const showRun = (
    detail: TicketDetail = ticketWithdrawal,
    { canReply = true, canRunWithdrawal = true } = {},
  ) =>
    render(
      <TicketScreen
        detail={detail}
        canReply={canReply}
        canDecideAppeal={false}
        canRunWithdrawal={canRunWithdrawal}
        operatorName="문의 담당"
      />,
    );
  const run = async () => {
    await userEvent.click(button('탈퇴 실행하기')!);
    const dialog = screen.getByRole('alertdialog', { name: '회원 탈퇴 실행' });
    expect(within(dialog).getByRole('button', { name: '탈퇴 실행' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('이유(필수)'), ' 11월 19일에 받은 요청 ');
    await userEvent.click(within(dialog).getByRole('button', { name: '탈퇴 실행' }));
  };
  const card = () => screen.getByRole('region', { name: '회원 탈퇴 실행' });

  it('is run with the state the operator read, once', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ requestedAt: FIRST, skipped: null }));
    showRun();
    await run();
    const result = await within(card()).findByRole('status');
    expect(result).toHaveTextContent('탈퇴를 요청했습니다');
    await waitFor(() => expect(result).toHaveFocus());
    const { url, body } = sent(0);
    expect(url).toBe(`/api/users/${ticket.requesterUserId}/restricted-withdrawal`);
    expect(body).toEqual({
      ticketId: ticket.id,
      expectedStatusChangedAt: ticket.statusChangedAt,
      reason: '11월 19일에 받은 요청',
    });
    expect(restrictedWithdrawalRequestSchema.safeParse(body).success).toBe(true);
    expect(button('탈퇴 실행하기')).toBeNull();

    // The run moved the inquiry, so the answer after it names that time.
    fetchMock.mockResolvedValueOnce(answered('RESOLVED', SECOND));
    await userEvent.type(answer(), '탈퇴를 처리했습니다.');
    await userEvent.click(button('답변 보내기')!);
    expect(sent(1).body).toMatchObject({ expectedStatusChangedAt: FIRST });
  });

  it('is not run once the member took it back, and shows that', async () => {
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict')).mockResolvedValueOnce(
      Response.json({
        ticket: { ...ticket, status: 'CLOSED', closedAt: FIRST, statusChangedAt: FIRST },
        messages: [
          ...ticketWithdrawal.messages,
          {
            ...ticketWithdrawal.messages[0]!,
            id: 'taken-back',
            body: '탈퇴 요청을 철회합니다.',
            createdAt: FIRST,
          },
        ],
      }),
    );
    showRun();
    await run();
    expect(await within(card()).findByRole('alert')).toHaveTextContent(
      '문의에 새 내용이 있어 실행하지 않았습니다.',
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(thread().at(-1)).toContain('탈퇴 요청을 철회합니다.');
    expect(button('탈퇴 실행하기')).toBeNull();
  });

  it('points to the member when the inquiry did not move', async () => {
    fetchMock
      .mockResolvedValueOnce(failed(409, 'conflict'))
      .mockResolvedValueOnce(Response.json(ticketWithdrawal));
    showRun();
    await run();
    expect(await within(card()).findByRole('alert')).toHaveTextContent('이미 실행했거나');
    expect(button('탈퇴 실행하기')).toBeEnabled();
  });

  it('keeps another failure in the window, with what was written', async () => {
    fetchMock.mockResolvedValueOnce(failed(500, 'internal_error'));
    showRun();
    await run();
    const dialog = screen.getByRole('alertdialog', { name: '회원 탈퇴 실행' });
    expect(await within(dialog).findByRole('alert')).toBeVisible();
    expect(within(dialog).getByLabelText('이유(필수)')).toHaveValue(' 11월 19일에 받은 요청 ');
  });

  it('is offered without the permission to answer', () => {
    showRun(ticketWithdrawal, { canReply: false });
    expect(button('탈퇴 실행하기')).toBeEnabled();
  });

  it.each([
    ['an operator who cannot decide measures', ticketWithdrawal, false],
    ['another inquiry', ticketOpen, true],
    ['a closed request', { ...ticketWithdrawal, ticket: { ...ticket, status: 'CLOSED' } }, true],
    [
      'a resolved request',
      { ...ticketWithdrawal, ticket: { ...ticket, status: 'RESOLVED' } },
      true,
    ],
  ] as const)('is not offered for %s', (_, detail, canRunWithdrawal) => {
    showRun(detail, { canRunWithdrawal });
    expect(button('탈퇴 실행하기')).toBeNull();
  });
});

describe('a page the browser kept', () => {
  it('is read again when this tab answered the inquiry after it', async () => {
    const { unmount } = show();
    expect(router.refresh).not.toHaveBeenCalled();
    unmount();
    noteTicketChange(ticketOpen.ticket.id, FIRST);
    show().unmount();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    show(ticketAppeal);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
