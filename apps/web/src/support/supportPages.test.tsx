import type { ReportDetail } from '@repo/safety-contract';
import {
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  type SupportTicketResponse,
  type SupportTicketStatus,
} from '@repo/shared/support';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
import FaqPageClient from './FaqPageClient';
import InquiriesPageClient from './InquiriesPageClient';
import InquiryDetailPageClient from './InquiryDetailPageClient';
import NewInquiryPageClient from './NewInquiryPageClient';
import SupportHomePageClient from './SupportHomePageClient';

const mockReplace = vi.fn();
const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

type Session = ReturnType<typeof useAuthSession>;
const retrySession = vi.fn();
const sessionIs = (
  status: Session['status'],
  reconsentRequired = false,
  restriction?: Session['restriction'],
) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    reconsentRequired,
    ...(restriction ? { restriction } : {}),
    resume: retrySession,
  } as unknown as Session);
/** A page whose own check has not answered, with what the page before it was told. */
const checking = (lastRestriction?: Session['restriction']) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status: 'loading',
    reconsentRequired: false,
    ...(lastRestriction ? { lastRestriction } : {}),
    resume: retrySession,
  } as unknown as Session);
const suspended = { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' } as const;

const FAQ = 'GET /api/support/faq';
const LATEST = 'GET /api/support/tickets?limit=3';
const LIST = 'GET /api/support/tickets';
const CREATE = 'POST /api/support/tickets';
const DETAIL = 'GET /api/support/tickets/t1';
const REPLY = 'POST /api/support/tickets/t1/messages';
const MAIL = 'PATCH /api/support/tickets/t1/email-reply-consent';
const SESSION = 'POST /api/auth/session/resolve';
const signedOutAnswer = ok({ status: 'unauthenticated' });

const faqs = ok({
  items: [{ id: 'f1', category: 'SEASON', question: '고칠 수 있나요?', answer: '네.' }],
});

function ticket(id: string, status: SupportTicketStatus = 'OPEN'): SupportTicketResponse {
  return {
    id,
    category: 'SEASON',
    subject: `문의 ${id}`,
    status,
    relatedEntityId: null,
    appealCategory: null,
    emailReplyConsent: true,
    lastMessageAt: '2026-12-20T03:00:00.000Z',
    closedAt: null,
    createdAt: '2026-12-20T03:00:00.000Z',
    updatedAt: '2026-12-20T03:00:00.000Z',
  };
}
const page = (ids: readonly string[], nextCursor: string | null = null) =>
  ok({
    items: ids.map((id) => ticket(id)),
    pageInfo: { hasNextPage: nextCursor !== null, nextCursor },
  });
const message = (id: string, body: string) => ({
  id,
  ticketId: 't1',
  senderType: 'USER',
  createdAt: '2026-12-20T03:00:00.000Z',
  body,
});
const appealedReport = {
  id: 'r3',
  targetType: 'PROFILE',
  targetLabel: '룸메 후보',
  reason: 'OTHER',
  receivedAt: '2026-12-18T03:00:00.000Z',
  status: 'RESOLVED',
  reviewStartedAt: null,
  closedAt: '2026-12-19T03:00:00.000Z',
  outcome: 'NO_ACTION',
  submission: {
    detail: '설명',
    optionalActionResult: null,
    seasonId: null,
    seasonLabel: null,
  },
  appeal: null,
} satisfies ReportDetail;
const detail = (status: SupportTicketStatus = 'OPEN') =>
  ok({ ticket: ticket('t1', status), messages: [message('m1', '처음 글')] });

const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  sessionIs('authenticated');
  mockReplace.mockReset();
  mockPush.mockReset();
  retrySession.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('the help center home', () => {
  it("shows a member the FAQ and their latest inquiries, and a visitor's login the way to write", async () => {
    stubBff({ [FAQ]: [faqs, faqs], [LATEST]: [page(['t1'])] });
    const { unmount } = render(<SupportHomePageClient mayBeSignedIn />);
    expect(await screen.findByRole('link', { name: /문의 t1/ })).toHaveAttribute(
      'href',
      '/support/inquiries/t1',
    );
    unmount();

    sessionIs('unauthenticated');
    render(<SupportHomePageClient mayBeSignedIn={false} />);
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
    expect(screen.getByRole('link', { name: /로그인하고 문의하기/ })).toHaveAttribute(
      'href',
      '/login?next=%2Fsupport%2Finquiries%2Fnew',
    );
    expect(screen.getByText('메일로 문의하기')).toBeVisible();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('waits as the page the login cookie says until the session check answers', () => {
    sessionIs('loading');
    const calls = stubBff({ [FAQ]: [faqs, faqs] });
    const { unmount } = render(<SupportHomePageClient mayBeSignedIn />);
    expect(screen.getByRole('heading', { name: '내 문의' })).toBeInTheDocument();
    unmount();

    render(<SupportHomePageClient mayBeSignedIn={false} />);
    expect(screen.queryByRole('heading', { name: '내 문의' })).toBeNull();
    expect(calls.map(({ call }) => call)).toEqual([FAQ, FAQ]);
  });

  it('keeps the page and reads no inquiries while the check has not answered', async () => {
    sessionIs('loading');
    const calls = stubBff({ [FAQ]: [faqs] });
    render(<SupportHomePageClient mayBeSignedIn />);
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls.map(({ call }) => call)).toEqual([FAQ]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('turns into the signed-out page when the session ended under it', async () => {
    stubBff({
      [FAQ]: [faqs],
      [LATEST]: [refused(401, 'AUTH_SESSION_INVALID')],
      [SESSION]: [signedOutAnswer],
    });
    render(<SupportHomePageClient mayBeSignedIn />);
    expect(await screen.findByRole('link', { name: /로그인하고 문의하기/ })).toBeVisible();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('reads no inquiry for a member who owes a reconsent and keeps the address to write to', async () => {
    sessionIs('authenticated', true);
    const calls = stubBff({ [FAQ]: [faqs] });
    render(<SupportHomePageClient mayBeSignedIn />);
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
    expect(screen.getByText('메일로 문의하기')).toBeVisible();
    expect(screen.queryByRole('link', { name: /로그인하고 문의하기/ })).toBeNull();
    expect(calls.map(({ call }) => call)).toEqual([FAQ]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('reads the FAQ again after a failed read', async () => {
    sessionIs('unauthenticated');
    stubBff({ [FAQ]: [refused(500, 'X'), faqs] });
    render(<FaqPageClient mayBeSignedIn={false} />);
    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
  });
});

describe("the member's inquiries", () => {
  it('brings the next ones under the list once each and moves the focus to the first of them', async () => {
    stubBff({ [LIST]: [page(['t1', 't2'], 'c1')], [`${LIST}?cursor=c1`]: [page(['t2', 't3'])] });
    render(<InquiriesPageClient />);
    await screen.findByRole('link', { name: /문의 t1/ });

    fireEvent.click(button('더 보기'));
    const next = await screen.findByRole('link', { name: /문의 t3/ });
    await waitFor(() => expect(next).toHaveFocus());
    expect(screen.getAllByRole('link', { name: /문의 t2/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('keeps the list when the next ones do not come', async () => {
    stubBff({ [LIST]: [page(['t1'], 'c1')], [`${LIST}?cursor=c1`]: [offline] });
    render(<InquiriesPageClient />);
    await screen.findByRole('link', { name: /문의 t1/ });
    fireEvent.click(button('더 보기'));
    expect(await screen.findByText('다음 문의를 불러오지 못했어요')).toBeVisible();
    expect(screen.getByRole('link', { name: /문의 t1/ })).toBeVisible();
  });

  it('sends a signed-out member to the login that comes back', () => {
    sessionIs('unauthenticated');
    render(<InquiriesPageClient />);
    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsupport%2Finquiries');
  });
});

describe('writing an inquiry', () => {
  const query = { category: 'SEASON', faq: 'f1' };
  function fill() {
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), { target: { value: '제목' } });
    fireEvent.change(screen.getByRole('textbox', { name: '내용' }), { target: { value: '본문' } });
    fireEvent.click(button('문의 보내기'));
  }

  it('sends it with the question opened last and opens it in place of the form', async () => {
    const calls = stubBff({ [CREATE]: [ok({ ticket: ticket('t1') })] });
    render(<NewInquiryPageClient query={query} />);
    fill();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/support/inquiries/t1?sent=1'));
    expect(calls[0]?.body).toEqual({
      category: 'SEASON',
      subject: '제목',
      body: '본문',
      emailReplyConsent: false,
      sourceFaqArticleId: 'f1',
    });
  });

  it('keeps the address through the login and the reconsent', () => {
    const target = '/support/inquiries/new?category=SEASON&faq=f1';
    sessionIs('unauthenticated');
    const { unmount } = render(<NewInquiryPageClient query={query} />);
    unmount();
    sessionIs('authenticated', true);
    render(<NewInquiryPageClient query={query} />);
    const next = mockReplace.mock.calls.map(([path]) => {
      const { pathname, searchParams } = new URL(String(path), 'https://web.test');
      return [pathname, searchParams.get('next')];
    });
    expect(next).toEqual([
      ['/login', target],
      ['/reconsent', target],
    ]);
  });

  it('says when it can be sent again over the limit, and keeps the text', async () => {
    stubBff({
      [CREATE]: [
        {
          status: 429,
          body: { code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-12-21T12:09:30.000Z' },
        },
      ],
    });
    render(<NewInquiryPageClient query={query} />);
    fill();
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent(/오후 9:10부터 다시 보낼 수 있어요/);
    await waitFor(() => expect(reason).toHaveFocus());
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('본문');
  });

  it.each([
    [offline, /네트워크를 확인한 뒤/],
    [refused(500, 'INTERNAL'), /잠시 후 다시 보내 주세요/],
    [refused(404, 'SUPPORT_RELATED_REPORT_NOT_FOUND'), /이의 신청할 대상을 찾지 못했어요/],
  ])('says why a send failed (%#)', async (reply, words) => {
    stubBff({ [CREATE]: [reply] });
    render(<NewInquiryPageClient query={query} />);
    fill();
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent(words);
    expect(reason.textContent).not.toMatch(INTERNAL_COPY_PATTERN);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('one inquiry', () => {
  const open = async () => {
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    await screen.findByText('처음 글');
  };
  function answer() {
    fireEvent.change(screen.getByRole('textbox', { name: '추가 문의' }), {
      target: { value: '더' },
    });
    fireEvent.click(button('보내기'));
  }

  it('joins the answer to the thread, moves the focus to it and empties the box', async () => {
    const calls = stubBff({
      [DETAIL]: [detail('WAITING_USER')],
      [REPLY]: [ok({ ticket: ticket('t1', 'WAITING_OPERATOR'), message: message('m2', '더') })],
    });
    await open();
    answer();
    const joined = await screen.findByText('더', { selector: 'li p' });
    await waitFor(() => expect(joined.closest('li')).toHaveFocus());
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toHaveValue('');
    expect(screen.getByText('답변 준비 중')).toBeVisible();
    expect(calls.at(-1)?.body).toEqual({ body: '더' });
  });

  it('keeps the text of an answer that failed', async () => {
    stubBff({ [DETAIL]: [detail()], [REPLY]: [refused(500, 'INTERNAL')] });
    await open();
    answer();
    expect(await screen.findByText('추가 문의를 보내지 못했어요')).toBeVisible();
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toHaveValue('더');
  });

  it('says when an answer over the limit can be sent again, and keeps its text', async () => {
    const limited = {
      status: 429,
      body: { code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-12-21T12:09:30.000Z' },
    };
    stubBff({ [DETAIL]: [detail()], [REPLY]: [limited, refused(500, 'INTERNAL')] });
    await open();
    answer();
    expect(await screen.findByText('지금은 추가 문의를 더 보낼 수 없어요')).toBeVisible();
    expect(screen.getByText(/오후 9:10부터 다시 보낼 수 있어요/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toHaveValue('더');

    // The next try fails for another reason, so the time goes.
    fireEvent.click(button('보내기'));
    expect(await screen.findByText('추가 문의를 보내지 못했어요')).toBeVisible();
    expect(screen.queryByText(/오후 9:10부터/)).toBeNull();
  });

  it.each([
    ['read again', detail('CLOSED')],
    ['that cannot be read again', offline],
  ])('keeps an answer an inquiry closed under the page refused, %s', async (_name, again) => {
    stubBff({ [DETAIL]: [detail(), again], [REPLY]: [refused(409, 'SUPPORT_TICKET_CLOSED')] });
    await open();
    answer();
    expect(await screen.findByText('문의가 닫혀서 보낼 수 없어요.')).toBeVisible();
    expect(screen.getByText('닫힘')).toBeVisible();
    const box = screen.getByRole('textbox', { name: '추가 문의' });
    expect(box).toHaveValue('더');
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveAccessibleDescription('문의가 닫혀서 보낼 수 없어요.');
    expect(screen.queryByRole('button', { name: '보내기' })).toBeNull();
  });

  it('goes on with the refused answer in a new inquiry, once and not in the address', async () => {
    const closed = { ...ticket('t1', 'CLOSED'), relatedEntityId: 'e3' };
    const calls = stubBff({
      [DETAIL]: [detail(), ok({ ticket: closed, messages: [message('m1', '처음 글')] })],
      [REPLY]: [refused(409, 'SUPPORT_TICKET_CLOSED')],
      [CREATE]: [offline],
    });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    await screen.findByText('처음 글');
    answer();
    await screen.findByText('문의가 닫혀서 보낼 수 없어요.');
    fireEvent.change(screen.getByRole('textbox', { name: '추가 문의' }), {
      target: { value: '더요' },
    });
    fireEvent.click(button('새 문의로 이어 쓰기'));
    expect(mockPush).toHaveBeenCalledWith('/support/inquiries/new?category=SEASON&related=e3');
    cleanup();

    const query = { category: 'SEASON', related: 'e3' };
    const { unmount } = render(<NewInquiryPageClient query={query} />);
    expect(screen.getByRole('textbox', { name: '제목' })).toHaveValue('문의 t1');
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('더요');
    fireEvent.click(button('문의 보내기'));
    await waitFor(() =>
      expect(calls.at(-1)?.body).toMatchObject({ body: '더요', category: 'SEASON' }),
    );
    unmount();

    render(<NewInquiryPageClient query={query} />);
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('');
  });

  // The record is read once the inquiry was: its box stays blank, the kind it already knows included, until then.
  it.each([
    ['the record', ok({ report: appealedReport }), '프로필 · 룸메 후보 신고'],
    ['only its kind when that read fails', refused(500, 'X'), '신고 처리 결과'],
  ])('shows nothing of what an appeal is about until it can show %s', async (_name, last, text) => {
    const appeal = {
      ...ticket('t1'),
      category: 'APPEAL',
      appealCategory: 'REPORT_RESULT',
      relatedEntityId: 'r3',
    };
    let answer!: () => void;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const calls = stubBff({
      [DETAIL]: [ok({ ticket: appeal, messages: [message('m1', '처음 글')] })],
      'GET /api/reports/r3': [held.then(() => last)],
    });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    await screen.findByText('처음 글');
    await waitFor(() => expect(calls.at(-1)?.call).toBe('GET /api/reports/r3'));
    expect(screen.getByRole('heading', { name: '이의 신청한 신고 결과' })).toBeVisible();
    expect(screen.queryByRole('list', { name: '이의 신청한 신고 결과' })).toBeNull();

    answer();
    expect(await screen.findByRole('list', { name: '이의 신청한 신고 결과' })).toHaveTextContent(
      text,
    );
  });

  it('shows the kind of an appeal while the read of what it is about goes unanswered, and the record once it is answered', async () => {
    const appeal = {
      ...ticket('t1'),
      category: 'APPEAL',
      appealCategory: 'REPORT_RESULT',
      relatedEntityId: 'r3',
    };
    stubBff({
      [DETAIL]: [ok({ ticket: appeal, messages: [message('m1', '처음 글')] })],
      'GET /api/reports/r3': [offline, ok({ report: appealedReport })],
    });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    const list = await screen.findByRole('list', { name: '이의 신청한 신고 결과' });
    expect(list).toHaveTextContent('신고 처리 결과');
    expect(list).not.toHaveTextContent('프로필 · 룸메 후보 신고');
    await waitFor(() => expect(list).toHaveTextContent('프로필 · 룸메 후보 신고'), {
      timeout: 3_000,
    });
    // No failure is said: it was asked again until it was answered.
    expect(screen.queryByText(/불러오지 못했/)).toBeNull();
  });

  // A measure takes one appeal (IE-R9), so a closed appeal against one has no new inquiry to go on in.
  it('does not go on from a closed appeal against a measure', async () => {
    const appeal = {
      ...ticket('t1', 'CLOSED'),
      category: 'APPEAL',
      appealCategory: 'SANCTION',
      relatedEntityId: 'e3',
    };
    stubBff({
      [DETAIL]: [detail(), ok({ ticket: appeal, messages: [message('m1', '처음 글')] })],
      [REPLY]: [refused(409, 'SUPPORT_TICKET_CLOSED')],
      'GET /api/enforcements/e3': [offline],
    });
    await open();
    answer();
    expect(await screen.findByText('문의가 닫혀서 보낼 수 없어요.')).toBeVisible();
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toHaveValue('더');
    expect(screen.queryByRole('button', { name: '새 문의로 이어 쓰기' })).toBeNull();
  });

  it('turns the mailed answers off and on again, and goes back and says so when a try failed', async () => {
    const saved = (emailReplyConsent: boolean) =>
      ok({ ticket: { ...ticket('t1'), emailReplyConsent } });
    const calls = stubBff({ [DETAIL]: [detail()], [MAIL]: [offline, saved(false), saved(true)] });
    await open();
    const mail = screen.getByRole('switch', { name: '답변을 메일로도 받기' });
    mail.focus();
    fireEvent.click(mail);
    expect(mail).toHaveAttribute('aria-checked', 'false');
    expect(await screen.findByRole('alert')).toHaveTextContent('메일 답변 설정을 바꾸지 못했어요');
    expect(mail).toHaveAttribute('aria-checked', 'true');

    for (const on of [false, true]) {
      fireEvent.click(mail);
      await waitFor(() => expect(mail).not.toHaveAttribute('aria-disabled'));
      expect(mail).toHaveAttribute('aria-checked', String(on));
      expect(calls.at(-1)?.body).toEqual({ emailReplyConsent: on });
      expect(screen.queryByRole('alert')).toBeNull();
    }
    expect(mail).toHaveFocus();
  });

  it('keeps an answer being written when the switch finds the inquiry closed', async () => {
    const closed = { ...ticket('t1', 'CLOSED'), emailReplyConsent: false };
    stubBff({ [DETAIL]: [detail()], [MAIL]: [ok({ ticket: closed })] });
    await open();
    const box = screen.getByRole('textbox', { name: '추가 문의' });
    fireEvent.change(box, { target: { value: '쓰던 글' } });
    const mail = screen.getByRole('switch');
    fireEvent.click(mail);
    await waitFor(() => expect(mail).not.toHaveAttribute('aria-disabled'));
    expect(mail).toHaveAttribute('aria-checked', 'false');
    expect(box).toHaveValue('쓰던 글');
  });

  it("reads a deleted or another member's inquiry as not found", async () => {
    stubBff({ [DETAIL]: [refused(404, 'SUPPORT_TICKET_NOT_FOUND')] });
    render(<InquiryDetailPageClient id="t1" justSent />);
    expect(await screen.findByRole('heading', { name: '문의를 찾을 수 없어요' })).toBeVisible();
  });

  it('says the connection is slow, then failed, and reads again', async () => {
    vi.useFakeTimers();
    try {
      let fail = (_: ReturnType<typeof refused>) => {};
      stubBff({ [DETAIL]: [new Promise((resolve) => (fail = resolve)), detail()] });
      render(<InquiryDetailPageClient id="t1" justSent={false} />);
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(screen.getByText('문의를 불러오는 데 시간이 걸리고 있어요.')).toBeInTheDocument();
      await act(async () => fail(refused(500, 'X')));
      fireEvent.click(button('다시 불러오기'));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByText('처음 글')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('comes back to this inquiry after the login when the session ended under it', async () => {
    stubBff({ [DETAIL]: [refused(401, 'AUTH_SESSION_INVALID')], [SESSION]: [signedOutAnswer] });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsupport%2Finquiries%2Ft1'),
    );
  });
});

describe('an appeal from its record only', () => {
  const appeal = { category: 'APPEAL', appeal: 'SANCTION', related: 'e3' };
  const writeAppeal = () => {
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), { target: { value: '제목' } });
    fireEvent.change(screen.getByRole('textbox', { name: '내용' }), { target: { value: '본문' } });
    fireEvent.click(button('이의 신청 보내기'));
  };
  const alreadyAppealed = refused(409, 'SUPPORT_APPEAL_ALREADY_SUBMITTED');

  it.each([
    ["the member's records", undefined, '/account/records'],
    ["a restricted member's restriction", suspended, '/restricted'],
  ] as const)('sends an appeal that names no record to %s', async (_name, restriction, target) => {
    sessionIs('authenticated', false, restriction);
    render(<NewInquiryPageClient query={{ category: 'APPEAL', appeal: 'SANCTION' }} />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith(target));
    expect(screen.queryByRole('textbox', { name: '내용' })).toBeNull();
  });

  it('opens the appeal a measure already has instead of a second one', async () => {
    stubBff({
      [CREATE]: [alreadyAppealed],
      'GET /api/enforcements/e3': [
        ok({
          notice: {
            id: 'e3',
            actionType: 'SUSPENSION',
            reasonCategory: 'OTHER',
            status: 'ACTIVE',
            seasonLabel: null,
            scopeLabel: '서비스 이용',
            policyBasisSummary: '근거',
            effectiveFrom: '2026-12-20T03:00:00.000Z',
            effectiveUntil: null,
            createdAt: '2026-12-20T03:00:00.000Z',
            appeal: { id: 't9', status: 'OPEN', submittedAt: '2026-12-21T03:00:00.000Z' },
          },
        }),
      ],
    });
    render(<NewInquiryPageClient query={appeal} />);
    writeAppeal();
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/support/inquiries/t9'),
    );
  });

  it('says the measure was appealed and keeps the text when the appeal cannot be read', async () => {
    stubBff({ [CREATE]: [alreadyAppealed], 'GET /api/enforcements/e3': [offline] });
    render(<NewInquiryPageClient query={appeal} />);
    writeAppeal();
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 이의를 신청한 조치입니다');
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('본문');
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

// AU-R164·SC-R7: a suspended or banned member keeps their inquiries and may write an appeal or a privacy request, in the
// restricted page's frame, whose only button is the logout.
describe("a restricted member's inquiries", () => {
  beforeEach(() => sessionIs('authenticated', true, suspended));
  const expectRestrictedFrame = () => {
    expect(button('로그아웃')).toBeVisible();
    expect(screen.queryByRole('link', { name: /알림/ })).toBeNull();
  };

  it('opens the help center with their inquiries and no way to write from it', async () => {
    const calls = stubBff({ [FAQ]: [faqs], [LATEST]: [page(['t1'])] });
    render(<SupportHomePageClient mayBeSignedIn />);
    expect(await screen.findByRole('link', { name: /문의 t1/ })).toBeVisible();
    expectRestrictedFrame();
    expect(calls.map(({ call }) => call).sort()).toEqual([FAQ, LATEST]);
    expect(screen.queryByText(/해결되지 않으면 문의를 남겨 주세요/)).toBeNull();
    expect(screen.queryByRole('link', { name: '문의하기' })).toBeNull();
  });

  // The service refuses the notifications of a restricted member, so no page of theirs starts to follow them.
  it.each([
    ['the help center', <SupportHomePageClient key="home" mayBeSignedIn />],
    ['the FAQ', <FaqPageClient key="faq" category={null} openId={null} mayBeSignedIn />],
    ['the inquiries', <InquiriesPageClient key="list" />],
    ['the form', <NewInquiryPageClient key="form" query={{ category: 'PRIVACY_REQUEST' }} />],
    ['one inquiry', <InquiryDetailPageClient key="one" id="t1" justSent={false} />],
  ])('does not follow the notifications on %s', async (_name, shown) => {
    const load = vi.fn(() => new Promise<never>(() => undefined));
    const follow = () => <NotificationFeedContext value={load}>{shown}</NotificationFeedContext>;
    const stub = () =>
      stubBff({ [FAQ]: [faqs], [LATEST]: [page([])], [LIST]: [page([])], [DETAIL]: [detail()] });
    stub();
    const { unmount } = render(follow());
    expectRestrictedFrame();
    expect(load).not.toHaveBeenCalled();
    unmount();

    // The same page of a member who is not restricted does.
    stub();
    sessionIs('authenticated');
    render(follow());
    await waitFor(() => expect(load).toHaveBeenCalled());
  });

  // The page before this one knew of the restriction, so this one starts in its frame.
  it.each([
    ['the help center', <SupportHomePageClient key="home" mayBeSignedIn />],
    ['the FAQ', <FaqPageClient key="faq" category={null} openId={null} mayBeSignedIn />],
    ['the inquiries', <InquiriesPageClient key="list" />],
    ['the form', <NewInquiryPageClient key="form" query={{ category: 'PRIVACY_REQUEST' }} />],
    ['one inquiry', <InquiryDetailPageClient key="one" id="t1" justSent={false} />],
  ])('stands in the restricted frame before the check answers on %s', async (_name, shown) => {
    checking(suspended);
    stubBff({ [FAQ]: [faqs] });
    render(shown);
    expectRestrictedFrame();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ['an appeal', { category: 'APPEAL', appeal: 'SANCTION', related: 'sanction.e1' }, 'APPEAL'],
    ['a privacy request', { category: 'SEASON' }, 'PRIVACY_REQUEST'],
  ])(
    'keeps what was written, and where, when the check says they are restricted (%s)',
    async (_name, query, category) => {
      checking();
      const calls = stubBff({ [CREATE]: [ok({ ticket: ticket('t1') })] });
      const { rerender } = render(<NewInquiryPageClient query={query} />);
      const subject = screen.getByRole('textbox', { name: '제목' });
      const body = screen.getByRole('textbox', { name: '내용' });
      fireEvent.change(subject, { target: { value: '적던 제목' } });
      fireEvent.change(body, { target: { value: '적던 글' } });
      body.focus();

      sessionIs('authenticated', true, suspended);
      rerender(<NewInquiryPageClient query={query} />);
      expectRestrictedFrame();
      expect(screen.getByRole('textbox', { name: '제목' })).toHaveValue('적던 제목');
      expect(screen.getByRole('textbox', { name: '내용' })).toBe(body);
      expect(body).toHaveValue('적던 글');
      expect(body).toHaveFocus();
      fireEvent.click(button(category === 'APPEAL' ? '이의 신청 보내기' : '문의 보내기'));
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(calls[0]?.body).toMatchObject({ category, subject: '적던 제목', body: '적던 글' });
    },
  );

  it('says nothing of a missing kind once the only one is taken for them', () => {
    checking();
    const { rerender } = render(<NewInquiryPageClient query={{}} />);
    fireEvent.click(button('문의 보내기'));
    expect(screen.getByRole('combobox', { name: '문의 분류' })).toBeInvalid();
    sessionIs('authenticated', true, suspended);
    rerender(<NewInquiryPageClient query={{}} />);
    expect(screen.getByRole('combobox', { name: '문의 분류' })).toHaveTextContent('개인정보');
    expect(screen.getByRole('combobox', { name: '문의 분류' })).not.toBeInvalid();
  });

  it('lists them without the notification count', async () => {
    const calls = stubBff({ [LIST]: [page(['t1'])] });
    render(<InquiriesPageClient />);
    expect(await screen.findByRole('link', { name: /문의 t1/ })).toBeVisible();
    expectRestrictedFrame();
    expect(calls.map(({ call }) => call)).toEqual([LIST]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('writes a privacy request and nothing else', async () => {
    const calls = stubBff({ [CREATE]: [ok({ ticket: ticket('t1') })] });
    render(<NewInquiryPageClient query={{ category: 'SEASON' }} />);
    expectRestrictedFrame();
    expect(screen.getByRole('combobox', { name: '문의 분류' })).toHaveTextContent('개인정보');
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), { target: { value: '제목' } });
    fireEvent.change(screen.getByRole('textbox', { name: '내용' }), { target: { value: '본문' } });
    fireEvent.click(button('문의 보내기'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/support/inquiries/t1?sent=1'));
    expect(calls[0]?.body).toMatchObject({ category: 'PRIVACY_REQUEST' });
  });

  it.each(['SUPPORT_TICKET_CATEGORY_RESTRICTED', 'AUTH_ACCOUNT_RESTRICTED'])(
    'goes to the restriction when the service refuses the inquiry of a member just restricted (%s)',
    async (code) => {
      sessionIs('authenticated');
      stubBff({ [CREATE]: [refused(403, code)] });
      render(<NewInquiryPageClient query={{ category: 'SEASON' }} />);
      fireEvent.change(screen.getByRole('textbox', { name: '제목' }), { target: { value: '제' } });
      fireEvent.change(screen.getByRole('textbox', { name: '내용' }), { target: { value: '본' } });
      fireEvent.click(button('문의 보내기'));
      await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/restricted'));
    },
  );

  it.each([
    ['SEASON', false],
    ['PRIVACY_REQUEST', true],
  ] as const)(
    'goes on from a closed inquiry only when they may write its kind (%s)',
    async (category, goesOn) => {
      const closed = { ...ticket('t1', 'CLOSED'), category };
      stubBff({
        [DETAIL]: [detail(), ok({ ticket: closed, messages: [message('m1', '처음 글')] })],
        [REPLY]: [refused(409, 'SUPPORT_TICKET_CLOSED')],
      });
      render(<InquiryDetailPageClient id="t1" justSent={false} />);
      await screen.findByText('처음 글');
      fireEvent.change(screen.getByRole('textbox', { name: '추가 문의' }), {
        target: { value: '더' },
      });
      fireEvent.click(button('보내기'));
      expect(await screen.findByText('문의가 닫혀서 보낼 수 없어요.')).toBeVisible();
      expect(screen.queryAllByRole('button', { name: '새 문의로 이어 쓰기' })).toHaveLength(
        goesOn ? 1 : 0,
      );
    },
  );

  // A withdrawal request asks for the withdrawal by itself, so no inquiry written by hand goes on from it.
  it.each([
    [
      'asks for the withdrawal again while restricted',
      suspended,
      '탈퇴 다시 요청하기',
      '/restricted/withdrawal',
      '문의가 닫혀서 보낼 수 없어요. 이 글은 새 탈퇴 요청에 함께 보내지 않아요.',
    ],
    [
      'withdraws on the account page once the restriction is over',
      undefined,
      '탈퇴 화면으로 가기',
      '/account/delete',
      '문의가 닫혀서 보낼 수 없어요. 이제 탈퇴 화면에서 바로 탈퇴할 수 있어요.',
    ],
  ] as const)(
    'goes on from a closed withdrawal request: %s',
    async (_name, restriction, action, path, reason) => {
      sessionIs('authenticated', restriction !== undefined, restriction);
      const asked = {
        ...ticket('t1'),
        category: 'PRIVACY_REQUEST',
        relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
      };
      const messages = [message('m1', '처음 글')];
      stubBff({
        [DETAIL]: [
          ok({ ticket: asked, messages }),
          ok({ ticket: { ...asked, status: 'CLOSED' }, messages }),
        ],
        [REPLY]: [refused(409, 'SUPPORT_TICKET_CLOSED')],
      });
      render(<InquiryDetailPageClient id="t1" justSent={false} />);
      await screen.findByText('처음 글');
      fireEvent.change(screen.getByRole('textbox', { name: '추가 문의' }), {
        target: { value: '더' },
      });
      fireEvent.click(button('보내기'));
      expect(await screen.findByRole('link', { name: action })).toHaveAttribute('href', path);
      const box = screen.getByRole('textbox', { name: '추가 문의' });
      expect(box).toHaveValue('더');
      expect(box).toHaveAccessibleDescription(reason);
      expect(screen.queryByRole('button', { name: '새 문의로 이어 쓰기' })).toBeNull();
    },
  );

  it('shows one inquiry with the answers and the restricted sent line', async () => {
    stubBff({ [DETAIL]: [detail()] });
    render(<InquiryDetailPageClient id="t1" justSent />);
    expect(await screen.findByText('처음 글')).toBeVisible();
    expectRestrictedFrame();
    expect(screen.getByText('문의를 보냈어요.')).toBeVisible();
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toBeEnabled();
  });
});
