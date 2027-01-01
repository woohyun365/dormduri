import type { ReportDetail } from '@repo/safety-contract';
import {
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  type SupportTicketResponse,
  type SupportTicketStatus,
} from '@repo/shared/support';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastDone } from '@/done/doneNotice';
import { expectDone } from '@/done/test-support/expectDone';
import { useAuthSession } from '@/auth/hooks';
import { dropMemory } from '@/auth/pageMemory';
import { supportCategoryLabels, supportCopy } from '@/screens/support/model/supportCopy';
import { pickCopy } from '@/screens/ui/model/pickCopy';
import { faqCategoryPath } from '@/screens/ui/model/servicePaths';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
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
const LIST = 'GET /api/support/tickets?group=ACTIVE';
const CLOSED = 'GET /api/support/tickets?group=CLOSED';
const HIDE = 'POST /api/support/tickets/hide';
const CREATE = 'POST /api/support/tickets';
const DETAIL = 'GET /api/support/tickets/t1';
const REPLY = 'POST /api/support/tickets/t1/messages';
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
const page = (
  ids: readonly string[],
  nextCursor: string | null = null,
  status: SupportTicketStatus = 'OPEN',
) =>
  ok({
    items: ids.map((id) => ticket(id, status)),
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
  targetNickname: '룸메',
  targetWithdrawn: false,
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

/** The refusal of a send over the limit that ends in so many seconds. */
const limitedFor = (seconds: number) => ({
  status: 429,
  body: {
    code: 'SUPPORT_TICKET_RATE_LIMITED',
    retryAt: new Date(Date.now() + seconds * 1000).toISOString(),
  },
});

const button = (name: string) => screen.getByRole('button', { name });
const group = (name: string) => screen.getByRole('region', { name });

beforeEach(() => {
  sessionIs('authenticated');
  mockReplace.mockReset();
  mockPush.mockReset();
  retrySession.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('the help center home', () => {
  // The home reads the questions alone: the member's own inquiries are a page of their own.
  it.each<[string, () => void, boolean, string, string | null]>([
    ['a member', () => sessionIs('authenticated'), true, '문의하기', '/support/inquiries/new'],
    [
      'a visitor',
      () => sessionIs('unauthenticated'),
      false,
      '로그인하고 문의하기',
      '/login?next=%2Fsupport%2Finquiries%2Fnew',
    ],
    [
      'a member who owes a reconsent',
      () => sessionIs('authenticated', true),
      true,
      '문의하기',
      '/support/inquiries/new',
    ],
  ])(
    'leads %s to the way to write, and reads no inquiry',
    async (who, session, cookie, name, href) => {
      session();
      const calls = stubBff({ [FAQ]: [faqs] });
      render(<SupportHomePageClient mayBeSignedIn={cookie} />);
      expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
      // Whom the writing page is no use to also has the address to write to.
      expect(screen.queryAllByText('메일로 문의하기')).toHaveLength(who === 'a member' ? 0 : 1);
      expect(calls.map(({ call }) => call)).toEqual([FAQ]);
      expect(mockReplace).not.toHaveBeenCalled();
    },
  );

  it('waits as the page the login cookie says until the session check answers', async () => {
    sessionIs('loading');
    const calls = stubBff({ [FAQ]: [faqs, faqs] });
    const { unmount } = render(<SupportHomePageClient mayBeSignedIn />);
    expect(screen.getByRole('link', { name: '문의하기' })).toBeInTheDocument();
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    unmount();

    render(<SupportHomePageClient mayBeSignedIn={false} />);
    expect(screen.getByRole('link', { name: '로그인하고 문의하기' })).toBeInTheDocument();
    expect(calls.map(({ call }) => call)).toEqual([FAQ, FAQ]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('comes back from the login to the topic or the question of its address', () => {
    sessionIs('unauthenticated');
    stubBff({ [FAQ]: [faqs, faqs] });
    const login = () => {
      const href = screen.getByRole('link', { name: '로그인' }).getAttribute('href') ?? '';
      return new URL(href, 'https://web.test').searchParams.get('next');
    };
    const { unmount } = render(<SupportHomePageClient category="SEASON" mayBeSignedIn={false} />);
    expect(login()).toBe('/support/faq?category=SEASON');
    unmount();
    render(<SupportHomePageClient openId="f1" mayBeSignedIn={false} />);
    expect(login()).toBe('/support/faq/f1');
  });

  // Next.js drops a move made while the browser goes back, as the phone's list of topics does when it closes.
  it('goes to a topic picked from the list only once the list has gone back over its entry', async () => {
    sessionIs('unauthenticated');
    stubBff({ [FAQ]: [faqs] });
    render(<SupportHomePageClient mayBeSignedIn={false} />);
    await screen.findByText('고칠 수 있나요?');
    fireEvent.click(screen.getByRole('combobox', { name: supportCopy.categoriesName }));
    // The list's own history entry.
    await act(async () => {});
    fireEvent.click(await screen.findByRole('option', { name: supportCategoryLabels.SEASON }));
    expect(mockPush).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledExactlyOnceWith(faqCategoryPath('SEASON')),
    );
  });

  it('reads the FAQ again after a failed read', async () => {
    sessionIs('unauthenticated');
    stubBff({ [FAQ]: [refused(500, 'X'), faqs] });
    render(<SupportHomePageClient mayBeSignedIn={false} />);
    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
  });
});

describe("the member's inquiries", () => {
  it('brings the next ones under the list once each and moves the focus to the first of them', async () => {
    stubBff({
      [LIST]: [page(['t1', 't2'], 'c1')],
      [`${LIST}&cursor=c1`]: [page(['t2', 't3'])],
      [CLOSED]: [page([])],
    });
    render(<InquiriesPageClient />);
    await screen.findByRole('link', { name: /문의 t1/ });

    fireEvent.click(button('더 보기'));
    const next = await screen.findByRole('link', { name: /문의 t3/ });
    await waitFor(() => expect(next).toHaveFocus());
    expect(screen.getAllByRole('link', { name: /문의 t2/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('keeps the list when the next ones do not come', async () => {
    stubBff({
      [LIST]: [page(['t1'], 'c1')],
      [`${LIST}&cursor=c1`]: [offline],
      [CLOSED]: [page([])],
    });
    render(<InquiriesPageClient />);
    await screen.findByRole('link', { name: /문의 t1/ });
    fireEvent.click(button('더 보기'));
    expect(await screen.findByText('다음 문의를 불러오지 못했어요')).toBeVisible();
    expect(screen.getByRole('link', { name: /문의 t1/ })).toBeVisible();
  });

  it('names the groups, and not one without inquiries', async () => {
    stubBff({
      [LIST]: [page(['t1']), page([])],
      [CLOSED]: [page([]), page(['t2'], null, 'CLOSED')],
    });
    const { unmount } = render(<InquiriesPageClient />);
    const names = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    await screen.findByRole('link', { name: /문의 t1/ });
    expect(names()).toEqual(['진행 중']);
    expect(screen.queryByRole('button', { name: '지우기' })).toBeNull();
    unmount();
    dropMemory();
    render(<InquiriesPageClient />);
    await screen.findByRole('link', { name: /문의 t2/ });
    expect(names()).toEqual(['닫힌 문의']);
    expect(button('지우기')).toBeVisible();
  });

  it('brings the next closed ones under the closed ones alone', async () => {
    const calls = stubBff({
      [LIST]: [page(['t1'], 'c1')],
      [CLOSED]: [page(['t2'], 'd1', 'CLOSED')],
      [`${CLOSED}&cursor=d1`]: [page(['t3'], null, 'CLOSED')],
    });
    render(<InquiriesPageClient />);
    await screen.findByRole('link', { name: /문의 t2/ });
    fireEvent.click(within(group('닫힌 문의')).getByRole('button', { name: '더 보기' }));
    expect(await within(group('닫힌 문의')).findByRole('link', { name: /문의 t3/ })).toBeVisible();
    expect(within(group('진행 중')).getAllByRole('link')).toHaveLength(1);
    expect(within(group('진행 중')).getByRole('button', { name: '더 보기' })).toBeVisible();
    expect(calls.map(({ call }) => call)).toEqual([LIST, CLOSED, `${CLOSED}&cursor=d1`]);
  });

  describe('deleting closed ones', () => {
    const box = (name: RegExp) => screen.getByRole('checkbox', { name });
    const start = async (openId?: string) => {
      render(<InquiriesPageClient openId={openId} />);
      await screen.findByRole('link', { name: /문의 t2/ });
      fireEvent.click(button('지우기'));
    };
    const confirm = async () => {
      const question = await screen.findByRole('alertdialog', { name: '선택한 항목을 지울까요?' });
      fireEvent.click(within(question).getByRole('button', { name: '지우기' }));
    };
    const closed = (...ids: string[]) => page(ids, null, 'CLOSED');

    it('picks among the closed ones alone, and the button counts them', async () => {
      const calls = stubBff({ [LIST]: [page(['t1'])], [CLOSED]: [closed('t2', 't3')] });
      await start();
      expect(screen.getAllByRole('checkbox')).toHaveLength(2);
      expect(screen.getByRole('link', { name: /문의 t1/ })).toBeVisible();
      expect(button('지우기')).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button('지우기'));
      expect(screen.queryByRole('alertdialog')).toBeNull();

      fireEvent.click(box(/문의 t2/));
      expect(button('1건 지우기')).not.toHaveAttribute('aria-disabled');
      fireEvent.click(button('전체 선택'));
      expect(button('2건 지우기')).toBeVisible();
      fireEvent.click(button('선택 해제'));
      expect(box(/문의 t2/)).not.toBeChecked();

      fireEvent.click(button('취소'));
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(button('지우기')).toHaveFocus();
      expect(calls).toHaveLength(2);
    });

    it('asks once, deletes them and says how many on the page they left', async () => {
      const calls = stubBff({
        [LIST]: [page(['t1']), page(['t1'])],
        [CLOSED]: [closed('t2', 't3', 't4'), closed('t4')],
        [HIDE]: [ok({ hiddenCount: 2 })],
      });
      await start();
      fireEvent.click(box(/문의 t2/));
      fireEvent.click(box(/문의 t3/));
      fireEvent.click(button('2건 지우기'));
      await confirm();
      await expectDone('2건을 지웠어요');
      expect(calls.find(({ call }) => call === HIDE)?.body).toEqual({ ticketIds: ['t2', 't3'] });
      expect(await screen.findByRole('link', { name: /문의 t4/ })).toBeVisible();
      expect(screen.queryByRole('link', { name: /문의 t[23]/ })).toBeNull();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      await waitFor(() => expect(screen.getByRole('heading', { name: '내 문의' })).toHaveFocus());
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('takes them away also when the list cannot be read again', async () => {
      stubBff({
        [LIST]: [page(['t1']), offline],
        [CLOSED]: [closed('t2', 't3'), offline],
        [HIDE]: [ok({ hiddenCount: 1 })],
      });
      await start();
      fireEvent.click(box(/문의 t2/));
      fireEvent.click(button('1건 지우기'));
      await confirm();
      await expectDone('1건을 지웠어요');
      expect(screen.queryByText(/문의 t2/)).toBeNull();
      expect(screen.getByRole('link', { name: /문의 t3/ })).toBeVisible();
    });

    it.each([
      ['does not reach the service', offline, pickCopy.again.unreached],
      ['is refused', refused(409, 'SUPPORT_TICKET_NOT_CLOSED'), pickCopy.again.refused],
    ])('keeps them picked and says so when it %s', async (_name, answer, again) => {
      stubBff({
        [LIST]: [page(['t1']), page(['t1'])],
        [CLOSED]: [closed('t2', 't3'), closed('t2', 't3')],
        [HIDE]: [answer],
      });
      await start();
      fireEvent.click(box(/문의 t3/));
      fireEvent.click(button('1건 지우기'));
      await confirm();
      expect(await screen.findByText('지우지 못했어요')).toBeVisible();
      expect(screen.getByText(again)).toBeVisible();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(box(/문의 t3/)).toBeChecked();
      expect(button('1건 지우기')).toBeVisible();
    });

    it('sends the member to the login when the session ended', async () => {
      stubBff({
        [LIST]: [page([])],
        [CLOSED]: [closed('t2')],
        [HIDE]: [refused(401, 'AUTH_REQUIRED')],
        [SESSION]: [signedOutAnswer],
      });
      await start();
      fireEvent.click(box(/문의 t2/));
      fireEvent.click(button('1건 지우기'));
      await confirm();
      await waitFor(() =>
        expect(mockReplace).toHaveBeenCalledWith(
          expect.stringMatching(/^\/login\?.*next=%2Fsupport%2Finquiries/),
        ),
      );
    });

    it.each([
      ['closes the open one with it', 't2', ['/support/inquiries']],
      ['leaves another open one open', 't3', []],
    ])('%s', async (_name, openId, replaced) => {
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      stubBff({
        [LIST]: [page(['t1']), page(['t1'])],
        [CLOSED]: [closed('t2', 't3'), closed('t3')],
        [HIDE]: [ok({ hiddenCount: 1 })],
      });
      await start(openId);
      fireEvent.click(box(/문의 t2/));
      fireEvent.click(button('1건 지우기'));
      await confirm();
      await waitFor(() => expect(screen.queryByText(/문의 t2/)).toBeNull());
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(mockReplace.mock.calls.flat()).toEqual(replaced);
    });
  });

  describe('the answer to a delete that comes late', () => {
    async function deleteSlowly(answer: Promise<ReturnType<typeof ok>>) {
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      stubBff({
        [LIST]: [page(['t1']), page(['t1'])],
        [CLOSED]: [page(['t2', 't3'], null, 'CLOSED'), page(['t3'], null, 'CLOSED')],
        [HIDE]: [answer],
      });
      const view = render(<InquiriesPageClient openId="t2" />);
      await screen.findByRole('link', { name: /문의 t2/ });
      fireEvent.click(screen.getByRole('button', { name: '지우기' }));
      fireEvent.click(screen.getByRole('checkbox', { name: /문의 t2/ }));
      fireEvent.click(screen.getByRole('button', { name: '1건 지우기' }));
      fireEvent.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: '지우기' }),
      );
      return view;
    }

    it('leaves the inquiry the member went to open', async () => {
      const answer = Promise.withResolvers<ReturnType<typeof ok>>();
      const view = await deleteSlowly(answer.promise);
      view.rerender(<InquiriesPageClient openId="t3" />);
      await act(async () => answer.resolve(ok({ hiddenCount: 1 })));
      await expectDone('1건을 지웠어요');
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('takes no one out of another page', async () => {
      const answer = Promise.withResolvers<ReturnType<typeof ok>>();
      const view = await deleteSlowly(answer.promise);
      view.unmount();
      await act(async () => answer.resolve(ok({ hiddenCount: 1 })));
      await expectDone('1건을 지웠어요');
      expect(mockReplace).not.toHaveBeenCalled();
    });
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
      sourceFaqArticleId: 'f1',
    });
  });

  it('says over the next page that it was sent, and a screen reader what comes next', async () => {
    stubBff({ [CREATE]: [ok({ ticket: ticket('t1') })] });
    render(<NewInquiryPageClient query={query} />);
    fill();
    await expectDone('문의를 보냈어요', '답변이 오면 알림으로 알려 드려요.');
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

  it('holds the button until the limit is over, then takes the words away and gives it the focus', async () => {
    stubBff({ [CREATE]: [limitedFor(1)] });
    render(<NewInquiryPageClient query={query} />);
    fill();
    const reason = await screen.findByRole('alert');
    expect(button('문의 보내기')).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(reason).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), { timeout: 3000 });
    expect(button('문의 보내기')).not.toHaveAttribute('aria-disabled');
    await waitFor(() => expect(button('문의 보내기')).toHaveFocus());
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

  it('holds the button until the limit is over, then takes the words away and gives it the focus', async () => {
    stubBff({ [DETAIL]: [detail()], [REPLY]: [limitedFor(1)] });
    await open();
    answer();
    const reason = await screen.findByRole('alert');
    expect(button('보내기')).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(reason).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), { timeout: 3000 });
    expect(button('보내기')).not.toHaveAttribute('aria-disabled');
    await waitFor(() => expect(button('보내기')).toHaveFocus());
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
    ['the record', ok({ report: appealedReport }), '프로필 · 룸메님 신고'],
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
    expect(list).not.toHaveTextContent('프로필 · 룸메님 신고');
    await waitFor(() => expect(list).toHaveTextContent('프로필 · 룸메님 신고'), {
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
            scope: 'SERVICE',
            policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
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

  /** One inquiry in the page of the member's inquiries, which has the bar, as its route's layout puts it. */
  const inquiryInPage = (justSent: boolean) => (
    <InquiriesPageClient key="one" openId="t1">
      <InquiryDetailPageClient id="t1" justSent={justSent} />
    </InquiriesPageClient>
  );

  it('opens the help center with no way to write from it, and reads no inquiry for it', async () => {
    const calls = stubBff({ [FAQ]: [faqs] });
    render(<SupportHomePageClient mayBeSignedIn />);
    expect(await screen.findByText('고칠 수 있나요?')).toBeVisible();
    expectRestrictedFrame();
    expect(calls.map(({ call }) => call)).toEqual([FAQ]);
    expect(screen.queryByText(/해결되지 않으면 문의를 남겨 주세요/)).toBeNull();
    expect(screen.queryByRole('link', { name: '문의하기' })).toBeNull();
    expect(screen.queryByText('찾는 답이 없나요?')).toBeNull();
  });

  // The service refuses the notifications of a restricted member, so no page of theirs starts to follow them.
  it.each([
    ['the help center', <SupportHomePageClient key="home" mayBeSignedIn />],
    ['a question', <SupportHomePageClient key="faq" openId="f1" mayBeSignedIn />],
    ['the inquiries', <InquiriesPageClient key="list" />],
    ['the form', <NewInquiryPageClient key="form" query={{ category: 'PRIVACY_REQUEST' }} />],
    ['one inquiry', inquiryInPage(false)],
  ])('does not follow the notifications on %s', async (_name, shown) => {
    const load = vi.fn(() => new Promise<never>(() => undefined));
    const follow = () => <NotificationFeedContext value={load}>{shown}</NotificationFeedContext>;
    const stub = () => stubBff({ [FAQ]: [faqs], [LIST]: [page([])], [DETAIL]: [detail()] });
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
    ['a question', <SupportHomePageClient key="faq" openId="f1" mayBeSignedIn />],
    ['the inquiries', <InquiriesPageClient key="list" />],
    ['the form', <NewInquiryPageClient key="form" query={{ category: 'PRIVACY_REQUEST' }} />],
    ['one inquiry', inquiryInPage(false)],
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
    const kinds = () => screen.getByRole('radiogroup', { name: '무엇에 대한 문의인가요?' });
    expect(kinds()).toHaveAccessibleDescription('문의 분류를 골라 주세요.');
    sessionIs('authenticated', true, suspended);
    rerender(<NewInquiryPageClient query={{}} />);
    expect(screen.getByRole('radio', { name: '개인정보 요청' })).toBeChecked();
    expect(kinds()).not.toHaveAccessibleDescription();
    expect(screen.queryByText('문의 분류를 골라 주세요.')).toBeNull();
  });

  it('lists them without the notification count', async () => {
    const calls = stubBff({ [LIST]: [page(['t1'])], [CLOSED]: [page(['t2'], null, 'CLOSED')] });
    render(<InquiriesPageClient />);
    expect(await screen.findByRole('link', { name: /문의 t1/ })).toBeVisible();
    expectRestrictedFrame();
    expect(calls.map(({ call }) => call)).toEqual([LIST, CLOSED]);
    expect(screen.getByRole('link', { name: /문의 t2/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: '지우기' })).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('writes a privacy request and nothing else', async () => {
    const calls = stubBff({ [CREATE]: [ok({ ticket: ticket('t1') })] });
    render(<NewInquiryPageClient query={{ category: 'SEASON' }} />);
    expectRestrictedFrame();
    expect(screen.getAllByRole('radio').map((kind) => kind.closest('label')?.textContent)).toEqual([
      '개인정보 요청',
    ]);
    expect(screen.getByRole('radio', { name: '개인정보 요청' })).toBeChecked();
    fireEvent.change(screen.getByRole('textbox', { name: '제목' }), { target: { value: '제목' } });
    fireEvent.change(screen.getByRole('textbox', { name: '내용' }), { target: { value: '본문' } });
    fireEvent.click(button('문의 보내기'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/support/inquiries/t1?sent=1'));
    expect(calls[0]?.body).toMatchObject({ category: 'PRIVACY_REQUEST' });
    await expectDone('문의를 보냈어요');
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

  it('shows a restricted member one inquiry with the answers, and does not say again that it was sent', async () => {
    stubBff({ [DETAIL]: [detail()] });
    render(inquiryInPage(true));
    expect(await screen.findByText('처음 글')).toBeVisible();
    expectRestrictedFrame();
    // The notice came when it was sent; the address read again says nothing of it.
    expect(lastDone()).toBeNull();
    expect(screen.queryByText(/문의를 보냈어요/)).toBeNull();
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toBeEnabled();
  });
});
