import type { AccountRestriction } from '@repo/account-contract';
import type { EnforcementNotice, EnforcementNoticeDetail } from '@repo/safety-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import MeasureDetailPageClient from './MeasureDetailPageClient';
import RestrictedPageClient from './RestrictedPageClient';
import WithdrawalRequestPageClient from './WithdrawalRequestPageClient';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
const leave = vi.hoisted(() => vi.fn());
vi.mock('@/auth/hooks/leavePage', () => ({ leaveForLanding: leave }));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

type Session = ReturnType<typeof useAuthSession>;
const cancelCheck = vi.fn();
const checkAgain = vi.fn();
const sessionIs = (status: Session['status'], restriction?: AccountRestriction) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    // The reconsent the member may owe waits behind the restriction.
    reconsentRequired: restriction !== undefined,
    ...(restriction ? { restriction } : {}),
    resume: checkAgain,
    cancel: cancelCheck,
  } as unknown as Session);
/** A page whose own check has not answered, with what the page before it was told. */
const checking = (lastRestriction?: AccountRestriction) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status: 'loading',
    reconsentRequired: false,
    ...(lastRestriction ? { lastRestriction } : {}),
    resume: checkAgain,
    cancel: cancelCheck,
  } as unknown as Session);
const suspended = { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' } as const;
const openEnded = { status: 'SUSPENDED', suspendedUntil: null } as const;
const banned = { status: 'BANNED' } as const;

const ACTIVE = 'GET /api/enforcements?status=ACTIVE&limit=50';
const MEASURE = 'GET /api/enforcements/sanction.e1';
const CREATE = 'POST /api/support/tickets';
const LOGOUT = 'POST /api/auth/logout';

const notice = (patch: Partial<EnforcementNotice> = {}): EnforcementNotice => ({
  id: 'sanction.e1',
  actionType: 'SUSPENSION',
  reasonCategory: 'SEXUAL_HARASSMENT',
  status: 'ACTIVE',
  seasonLabel: null,
  scopeLabel: '서비스 이용',
  policyBasisSummary: '이용약관 제8조',
  effectiveFrom: '2026-12-16T06:00:00.000Z',
  effectiveUntil: suspended.suspendedUntil,
  createdAt: '2026-12-16T06:00:00.000Z',
  ...patch,
});
const list = (...items: readonly EnforcementNotice[]) =>
  ok({ items, pageInfo: { hasNextPage: false, nextCursor: null } });
const read = (
  patch: Partial<EnforcementNotice> = {},
  appeal: EnforcementNoticeDetail['appeal'] = null,
) => ok({ notice: { ...notice(patch), appeal } });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const hrefOf = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href');

beforeEach(() => {
  mockReplace.mockReset();
  leave.mockReset();
  cancelCheck.mockReset();
  checkAgain.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

// The page every other page sends a suspended or banned member to (AU-R164).
describe('the restriction', () => {
  it('says until when, what and why, and opens the appeal of that measure', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [ACTIVE]: [list(notice())], [MEASURE]: [read()] });
    const { container } = render(<RestrictedPageClient />);

    // The title and the end come from the session, before the measure is read.
    expect(
      screen.getByRole('heading', { level: 1, name: '계정 이용이 정지되었습니다' }),
    ).toBeVisible();
    const until = screen.getByText('2027년 1월 15일 오후 3:00');
    expect(until).toBeVisible();
    expect(until.parentElement).toHaveTextContent(
      '2027년 1월 15일 오후 3:00까지 룸메 찾기, 매칭, 채팅을 이용할 수 없습니다.',
    );

    // Why, since when and on what ground come with the read.
    await screen.findByText(/성희롱/);
    const facts = screen.getByRole('heading', { name: '조치 내용' }).closest('section');
    expect(facts).toHaveTextContent('성희롱');
    expect(facts).toHaveTextContent('2026년 12월 16일 오후 3:00');
    expect(facts).toHaveTextContent('이용약관 제8조');
    expect(hrefOf(/^이의 신청하기/)).toBe(
      '/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=sanction.e1',
    );
    expect(hrefOf(/탈퇴 요청/)).toBe('/restricted/withdrawal');
    expect(hrefOf(/개인정보 요청/)).toBe('/support/inquiries/new?category=PRIVACY_REQUEST');
    expect(hrefOf(/내 문의/)).toBe('/support/inquiries');
    expect(container.textContent).not.toMatch(INTERNAL_COPY_PATTERN);
    // Nothing the service refuses a restricted member is read, and nobody is sent on, a reconsent owed or not.
    expect(calls.map(({ call }) => call)).toEqual([ACTIVE, MEASURE]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a suspension without an end',
      openEnded,
      { effectiveUntil: null },
      '계정 이용이 정지되었습니다',
      /정지 해제 시점은 운영팀 검토 후 안내해 드립니다/,
    ],
    [
      'a ban',
      banned,
      { actionType: 'PERMANENT_BAN', effectiveUntil: null },
      '영구 이용 정지된 계정입니다',
      /룸메 찾기, 매칭, 채팅을 더 이상 이용할 수 없습니다/,
    ],
  ] as const)('tells %s', async (_name, restriction, patch, title, words) => {
    sessionIs('authenticated', restriction);
    stubBff({ [ACTIVE]: [list(notice(patch))], [MEASURE]: [read(patch)] });
    render(<RestrictedPageClient />);
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(screen.getByText(words)).toBeVisible();
    expect(
      screen.getByText('한 번만 신청할 수 있고, 7일 안에 결과를 알려 드립니다.'),
    ).toBeVisible();
  });

  it.each([
    ['OPEN', '검토 중'],
    ['WAITING_USER', '답변 필요'],
    ['RESOLVED', '검토 마침'],
  ] as const)(
    'leads to the appeal already written (%s) instead of a new one',
    async (status, badge) => {
      sessionIs('authenticated', suspended);
      const appeal = { id: 't1', status, submittedAt: '2026-12-18T03:00:00.000Z' };
      stubBff({ [ACTIVE]: [list(notice())], [MEASURE]: [read({}, appeal)] });
      render(<RestrictedPageClient />);
      const written = await screen.findByRole('link', { name: /보낸 이의 신청/ });
      expect(written).toHaveAttribute('href', '/support/inquiries/t1');
      expect(written).toHaveTextContent(badge);
      expect(screen.queryByRole('link', { name: /^이의 신청하기/ })).toBeNull();
    },
  );

  it('is about the measure that lasts the longest, with the others in force beside it', async () => {
    sessionIs('authenticated', suspended);
    const hidden = notice({ id: 'restriction.e2', actionType: 'CONTENT_RESTRICTION' });
    const shorter = notice({ id: 'sanction.e0', effectiveUntil: '2026-12-30T06:00:00.000Z' });
    stubBff({ [ACTIVE]: [list(hidden, shorter, notice())], [MEASURE]: [read()] });
    render(<RestrictedPageClient />);
    const others = await screen.findByRole('list', { name: '함께 진행 중인 조치' });
    expect(
      within(others)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/account/records/measures/restriction.e2',
      '/account/records/measures/sanction.e0',
    ]);
  });

  it('keeps the title and the ways when the measure cannot be read, and reads it again', async () => {
    sessionIs('authenticated', suspended);
    stubBff({ [ACTIVE]: [refused(500, 'X'), list(notice())], [MEASURE]: [read()] });
    render(<RestrictedPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    expect(hrefOf(/탈퇴 요청/)).toBe('/restricted/withdrawal');
  });

  it('says so when the service has no measure for the restriction', async () => {
    sessionIs('authenticated', suspended);
    stubBff({ [ACTIVE]: [list()] });
    render(<RestrictedPageClient />);
    expect(await screen.findByText('조치 내용을 불러오지 못했어요')).toBeVisible();
    expect(screen.queryByRole('link', { name: /^이의 신청하기/ })).toBeNull();
    expect(hrefOf(/내 문의/)).toBe('/support/inquiries');
  });

  it.each([
    ['a member who is not restricted any more to the arrival screen', 'authenticated', '/account'],
    ['a signed-out visitor to the login', 'unauthenticated', '/login?next=%2Frestricted'],
  ] as const)('sends %s', async (_name, status, target) => {
    sessionIs(status);
    const calls = stubBff({});
    const { container } = render(<RestrictedPageClient />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith(target));
    expect(container).not.toHaveTextContent('정지');
    expect(calls).toEqual([]);
  });

  it('goes to the login when the session ended while the page was open', async () => {
    sessionIs('authenticated', suspended);
    stubBff({
      [ACTIVE]: [refused(401, 'AUTH_SESSION_INVALID')],
      'POST /api/auth/session/resolve': [ok({ status: 'unauthenticated' })],
    });
    render(<RestrictedPageClient />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Frestricted'),
    );
  });

  it('logs out once from the bar, and keeps the button for another try when it failed', async () => {
    sessionIs('authenticated', suspended);
    const answered = Promise.withResolvers<ReturnType<typeof ok>>();
    const calls = stubBff({
      [ACTIVE]: [list(notice())],
      [MEASURE]: [read()],
      [LOGOUT]: [answered.promise, ok({ success: true })],
    });
    render(<RestrictedPageClient />);
    await screen.findByRole('link', { name: /^이의 신청하기/ });
    fireEvent.click(button('로그아웃'));
    fireEvent.click(button('로그아웃'));
    expect(cancelCheck).toHaveBeenCalledOnce();
    await act(async () => answered.resolve(refused(503, 'X')));
    expect(await screen.findByText('잠시 후 다시 로그아웃해 주세요.')).toBeVisible();
    expect(leave).not.toHaveBeenCalled();
    fireEvent.click(button('로그아웃'));
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(calls.filter(({ call }) => call === LOGOUT)).toHaveLength(2);
  });
});

// The request is an inquiry the operators act on (IE-R8); the account itself changes only when they do.
describe('the withdrawal request', () => {
  const send = () => fireEvent.click(button('탈퇴 요청 보내기'));
  const agree = () =>
    fireEvent.click(screen.getByRole('checkbox', { name: '위 내용을 확인했습니다' }));

  it.each([
    ['a suspended', suspended, '정지 기간에는 같은 학교 이메일로 할 수 없습니다.'],
    ['a banned', banned, '탈퇴한 날부터 3년 동안 같은 학교 이메일로 할 수 없습니다.'],
  ] as const)('tells %s member what stays after it', (_name, restriction, words) => {
    sessionIs('authenticated', restriction);
    render(<WithdrawalRequestPageClient />);
    expect(screen.getByText('다시 가입')).toBeVisible();
    expect(screen.getByText(words)).toBeVisible();
    expect(hrefOf(/정지 안내/)).toBe('/restricted');
  });

  it('is sent only after the box, as a privacy request that says it is a withdrawal', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [CREATE]: [ok({ ticket: ticketOf('t1') })] });
    render(<WithdrawalRequestPageClient />);
    // Until the box is ticked the button is off, and only a screen reader is told why (Owner 2026-12-31).
    const submit = button('탈퇴 요청 보내기');
    const reason = '위 내용을 확인하고 체크하면 보낼 수 있어요.';
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveAccessibleDescription(reason);
    send();
    expect(screen.getByRole('checkbox')).toHaveFocus();
    expect(screen.getByText(reason)).toHaveClass('sr-only');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls).toEqual([]);

    agree();
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(reason)).toBeNull();
    send();
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/support/inquiries/t1?sent=1'),
    );
    expect(calls).toEqual([
      {
        call: CREATE,
        body: {
          category: 'PRIVACY_REQUEST',
          relatedEntityId: 'account-withdrawal',
          subject: '탈퇴 요청',
          body: '계정 탈퇴를 요청합니다. 탈퇴 전 안내를 모두 확인했습니다.',
          emailReplyConsent: false,
        },
      },
    ]);
  });

  it.each([
    [offline, /네트워크를 확인한 뒤/],
    [refused(500, 'INTERNAL'), /잠시 후 다시 보내 주세요/],
    [
      {
        status: 429,
        body: { code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-12-21T12:09:30.000Z' },
      },
      /오후 9:10부터 다시 보낼 수 있어요/,
    ],
  ])('says why it was not sent and keeps the box (%#)', async (reply, words) => {
    sessionIs('authenticated', suspended);
    stubBff({ [CREATE]: [reply] });
    render(<WithdrawalRequestPageClient />);
    agree();
    send();
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent(words);
    await waitFor(() => expect(reason).toHaveFocus());
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  // What stays after it differs for a banned member, so nothing is said or agreed to before the restriction is known.
  it('asks nothing until the restriction is known, and logs out meanwhile', async () => {
    checking();
    stubBff({ [LOGOUT]: [ok({ success: true })] });
    const { rerender } = render(<WithdrawalRequestPageClient />);
    expect(screen.getByRole('heading', { level: 1, name: '탈퇴 요청' })).toBeVisible();
    expect(screen.queryByText('조치 내용을 불러오고 있어요.')).toBeNull();
    expect(await screen.findByText('조치 내용을 불러오고 있어요.')).toBeInTheDocument();
    expect(screen.queryByText('다시 가입')).toBeNull();
    expect(screen.queryByText(/같은 학교 이메일로/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '탈퇴 요청 보내기' })).toBeNull();
    fireEvent.click(button('로그아웃'));
    expect(cancelCheck).toHaveBeenCalledOnce();
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());

    sessionIs('authenticated', banned);
    rerender(<WithdrawalRequestPageClient />);
    expect(screen.getByText(/탈퇴한 날부터 3년 동안/)).toBeVisible();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('says what the last check told at once, and takes back a box ticked under words that changed', () => {
    checking(suspended);
    const { rerender } = render(<WithdrawalRequestPageClient />);
    expect(screen.getByText(/정지 기간에는 같은 학교 이메일로/)).toBeVisible();
    agree();
    sessionIs('authenticated', suspended);
    rerender(<WithdrawalRequestPageClient />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    sessionIs('authenticated', banned);
    rerender(<WithdrawalRequestPageClient />);
    expect(screen.getByText(/탈퇴한 날부터 3년 동안/)).toBeVisible();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('is not a page of a member who is not restricted', async () => {
    sessionIs('authenticated');
    render(<WithdrawalRequestPageClient />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/account'));
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

// A logout cuts the running check, so one that failed starts it again: the page would wait for it for good.
describe('a logout before the check answered', () => {
  it('takes the check up again after each logout that failed', async () => {
    checking();
    stubBff({ [LOGOUT]: [refused(503, 'X'), refused(503, 'X')] });
    const { rerender } = render(<RestrictedPageClient />);
    fireEvent.click(button('로그아웃'));
    expect(await screen.findByText('잠시 후 다시 로그아웃해 주세요.')).toBeVisible();
    expect(checkAgain).toHaveBeenCalledOnce();

    sessionIs('authenticated', suspended);
    stubBff({ [LOGOUT]: [refused(503, 'X')], [ACTIVE]: [list()] });
    rerender(<RestrictedPageClient />);
    fireEvent.click(button('로그아웃'));
    await waitFor(() => expect(checkAgain).toHaveBeenCalledTimes(2));
    expect(screen.getByText('잠시 후 다시 로그아웃해 주세요.')).toBeVisible();
  });
});

describe('a restriction that ended while its page stood open', () => {
  it('leaves for the arrival screen when the service asks for the reconsent', async () => {
    sessionIs('authenticated', suspended);
    stubBff({ [CREATE]: [refused(403, 'AUTH_RECONSENT_REQUIRED')] });
    render(<WithdrawalRequestPageClient />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button('탈퇴 요청 보내기'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/account'));
  });
});

describe('one measure on a restricted member', () => {
  it('stands in the restricted frame before the check answers', () => {
    checking(suspended);
    render(<MeasureDetailPageClient id="sanction.e1" />);
    expect(button('로그아웃')).toBeVisible();
    expect(screen.queryByRole('link', { name: /알림/ })).toBeNull();
  });

  it('stands in the restricted frame, leading back to the restriction', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [MEASURE]: [read()] });
    const followNotices = vi.fn(() => new Promise<never>(() => undefined));
    render(
      <NotificationFeedContext value={followNotices}>
        <MeasureDetailPageClient id="sanction.e1" />
      </NotificationFeedContext>,
    );
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    expect(followNotices).not.toHaveBeenCalled();
    expect(hrefOf(/정지 안내/)).toBe('/restricted');
    expect(button('로그아웃')).toBeVisible();
    expect(calls.map(({ call }) => call)).toEqual([MEASURE]);
  });
});

function ticketOf(id: string) {
  return {
    id,
    category: 'PRIVACY_REQUEST',
    subject: '탈퇴 요청',
    status: 'OPEN',
    relatedEntityId: 'account-withdrawal',
    appealCategory: null,
    emailReplyConsent: false,
    lastMessageAt: '2026-12-20T03:00:00.000Z',
    closedAt: null,
    createdAt: '2026-12-20T03:00:00.000Z',
    updatedAt: '2026-12-20T03:00:00.000Z',
  };
}
