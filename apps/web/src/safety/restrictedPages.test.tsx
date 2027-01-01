import type { AccountRestriction } from '@repo/account-contract';
import type { EnforcementNotice, EnforcementNoticeDetail } from '@repo/safety-contract';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionCheckRuns } from '@/auth/api/session-check';
import { useAuthSession } from '@/auth/hooks';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import { makeCurrentUser } from '@/test/current-user';
import MeasureDetailPageClient from './MeasureDetailPageClient';
import RecordsPageClient from './RecordsPageClient';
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
const REQUEST = 'POST /api/users/me/withdrawal-request';
const PASSWORD = 'entered-again-1';
const LOGOUT = 'POST /api/auth/logout';
const CHECK = 'POST /api/auth/session/resolve';
const signedIn = {
  status: 'authenticated',
  user: makeCurrentUser().user,
} as const;

const notice = (patch: Partial<EnforcementNotice> = {}): EnforcementNotice => ({
  id: 'sanction.e1',
  actionType: 'SUSPENSION',
  reasonCategory: 'SEXUAL_HARASSMENT',
  status: 'ACTIVE',
  seasonLabel: null,
  scope: 'SERVICE',
  policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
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
/** The lines of the measure, each its name and its value. */
const facts = () =>
  screen
    .getAllByRole('term')
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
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

    // The title comes from the session, before the measure is read.
    expect(
      screen.getByRole('heading', { level: 1, name: '계정 이용이 정지되었습니다' }),
    ).toBeVisible();

    // Why, what it limits, from when to when and on what ground come with the read.
    await screen.findByText(/성희롱/);
    expect(facts()).toEqual([
      ['사유', '성희롱·성적 불쾌감'],
      ['범위', '서비스 전체'],
      ['시작일', '2026년 12월 16일 오후 3:00'],
      ['종료일', '2027년 1월 15일 오후 3:00'],
      ['근거', '서비스 이용 기준의 중대한 위반 또는 반복 위반'],
    ]);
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
      '미정 (운영팀 검토 후 안내)',
    ],
    [
      'a ban',
      banned,
      { actionType: 'PERMANENT_BAN', effectiveUntil: null },
      '영구 이용 정지된 계정입니다',
      '해당 없음',
    ],
  ] as const)('tells %s', async (_name, restriction, patch, title, words) => {
    sessionIs('authenticated', restriction);
    stubBff({ [ACTIVE]: [list(notice(patch))], [MEASURE]: [read(patch)] });
    render(<RestrictedPageClient />);
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible();
    expect(facts()).toContainEqual(['종료일', words]);
    expect(screen.getByText('한 번만 신청 가능 · 7일 안에 결과 안내')).toBeVisible();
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
    const again = await screen.findByRole('button', { name: '다시 불러오기' });
    fireEvent.click(again);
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

  it('reads again for a measure the service did not have', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [ACTIVE]: [list(), list(notice())], [MEASURE]: [read()] });
    render(<RestrictedPageClient />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/문의 메일/);
    fireEvent.click(button('다시 불러오기'));
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls.map(({ call }) => call)).toEqual([ACTIVE, ACTIVE, MEASURE]);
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
  const signUpAgain = '제한 기간(탈퇴 후 최대 3년) 동안 같은 학교 이메일로 가입할 수 없습니다.';
  const send = () => fireEvent.click(button('탈퇴 요청 보내기'));
  const agree = () =>
    fireEvent.click(screen.getByRole('checkbox', { name: '위 내용을 확인했습니다' }));
  const field = () => screen.getByLabelText('비밀번호');
  const enter = (value = PASSWORD) => fireEvent.change(field(), { target: { value } });

  it.each([
    ['a suspended', suspended],
    ['a banned', banned],
  ] as const)('tells %s member what stays after it', (_name, restriction) => {
    sessionIs('authenticated', restriction);
    render(<WithdrawalRequestPageClient />);
    expect(screen.getByText('다시 가입')).toBeVisible();
    expect(screen.getByText('주고받은 채팅')).toBeVisible();
    expect(screen.getByText(signUpAgain)).toBeVisible();
    expect(hrefOf(/정지 안내/)).toBe('/restricted');
  });

  it('is sent only after the box, with the password alone', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [REQUEST]: [ok({ ticketId: 't1' })] });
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

    enter();
    agree();
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(reason)).toBeNull();
    send();
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/support/inquiries/t1?sent=1'),
    );
    expect(calls).toEqual([{ call: REQUEST, body: { password: PASSWORD } }]);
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
    stubBff({ [REQUEST]: [reply] });
    render(<WithdrawalRequestPageClient />);
    enter();
    agree();
    send();
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent(words);
    await waitFor(() => expect(reason).toHaveFocus());
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('asks for the password at its field, and says there that it is wrong', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [REQUEST]: [refused(400, 'ACCOUNT_DELETION_PASSWORD_MISMATCH')] });
    render(<WithdrawalRequestPageClient />);
    agree();
    send();
    await waitFor(() => expect(field()).toHaveFocus());
    expect(field()).toHaveAccessibleDescription('비밀번호를 입력해 주세요.');
    expect(calls).toEqual([]);

    enter();
    expect(field()).not.toHaveAttribute('aria-invalid', 'true');
    button('탈퇴 요청 보내기').focus();
    send();
    await waitFor(() => expect(field()).toHaveAccessibleDescription('비밀번호가 일치하지 않아요.'));
    await waitFor(() => expect(field()).toHaveFocus());
    expect(field()).toHaveValue(PASSWORD);
    expect(button('탈퇴 요청 보내기')).not.toHaveAttribute('aria-disabled');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('holds the button over the limit of tries at the password too', async () => {
    sessionIs('authenticated', suspended);
    stubBff({
      [REQUEST]: [
        { status: 429, body: { code: 'AUTH_ACCOUNT_PASSWORD_THROTTLED', retryAfterSeconds: 90 } },
      ],
    });
    render(<WithdrawalRequestPageClient />);
    enter();
    agree();
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(/부터 다시 보낼 수 있어요/);
    expect(button('탈퇴 요청 보내기')).toHaveAttribute('aria-disabled', 'true');
  });

  it('holds the button over the limit until its time, and then lets it go by itself', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-21T12:00:00.000Z') });
    try {
      sessionIs('authenticated', suspended);
      const calls = stubBff({
        [REQUEST]: [
          {
            status: 429,
            body: { code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-12-21T12:09:30.000Z' },
          },
        ],
      });
      render(<WithdrawalRequestPageClient />);
      enter();
      agree();
      send();
      await act(async () => vi.advanceTimersByTimeAsync(0));
      const submit = button('탈퇴 요청 보내기');
      expect(screen.getByRole('alert')).toHaveTextContent(/오후 9:10부터 다시 보낼 수 있어요/);
      expect(submit).toHaveAttribute('aria-disabled', 'true');
      expect(submit).toHaveAccessibleDescription(/오후 9:10부터/);
      send();
      expect(screen.getByRole('alert')).toHaveFocus();
      expect(calls).toHaveLength(1);

      await act(async () => vi.advanceTimersByTimeAsync(9 * 60_000));
      expect(submit).toHaveAttribute('aria-disabled', 'true');
      await act(async () => vi.advanceTimersByTimeAsync(31_000));
      expect(submit).not.toHaveAttribute('aria-disabled');
      expect(screen.queryByRole('alert')).toBeNull();
      // The words left with the focus on them, so the button that is on again takes it.
      expect(submit).toHaveFocus();
      expect(screen.getByRole('checkbox')).toBeChecked();
    } finally {
      vi.useRealTimers();
    }
  });

  // Its words are the same for every restriction, so nothing waits for the check but the request itself.
  it('stands whole before the check answers, and logs out meanwhile', async () => {
    checking();
    const calls = stubBff({ [LOGOUT]: [ok({ success: true })] });
    render(<WithdrawalRequestPageClient />);
    expect(screen.getByRole('heading', { level: 1, name: '탈퇴 요청' })).toBeVisible();
    expect(screen.getByText(signUpAgain)).toBeVisible();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(button('탈퇴 요청 보내기')).toHaveAttribute('aria-disabled', 'true');
    send();
    expect(calls).toEqual([]);
    fireEvent.click(button('로그아웃'));
    expect(cancelCheck).toHaveBeenCalledOnce();
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
  });

  it('is sent only once the check said that the member is restricted', async () => {
    checking();
    const answered = Promise.withResolvers<ReturnType<typeof ok>>();
    const calls = stubBff({
      [CHECK]: [answered.promise],
      [REQUEST]: [ok({ ticketId: 't1' })],
    });
    render(<WithdrawalRequestPageClient />);
    enter();
    agree();
    send();
    expect(await screen.findByRole('button', { name: '보내는 중' })).toBeVisible();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(calls.map(({ call }) => call)).toEqual([CHECK]);
    await act(async () => answered.resolve(ok({ ...signedIn, restriction: suspended })));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/support/inquiries/t1?sent=1'),
    );
    expect(calls.map(({ call }) => call)).toEqual([CHECK, REQUEST]);
  });

  it.each([
    ['is not restricted', signedIn],
    ['is signed out', { status: 'unauthenticated' }],
  ])('is not sent for a member the check says %s', async (_what, answer) => {
    checking();
    const calls = stubBff({ [CHECK]: [ok(answer)] });
    render(<WithdrawalRequestPageClient />);
    enter();
    agree();
    send();
    await waitFor(() => expect(sessionCheckRuns()).toBe(false));
    await act(async () => undefined);
    expect(calls.map(({ call }) => call)).toEqual([CHECK]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when the check it waits for does not reach the service', async () => {
    checking();
    const calls = stubBff({ [CHECK]: [offline] });
    render(<WithdrawalRequestPageClient />);
    enter();
    agree();
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(/네트워크를 확인한 뒤/);
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(calls.map(({ call }) => call)).toEqual([CHECK]);
  });

  it('keeps the box when the check tells another restriction, as the words are the same', () => {
    checking(suspended);
    const { rerender } = render(<WithdrawalRequestPageClient />);
    agree();
    for (const restriction of [suspended, banned]) {
      sessionIs('authenticated', restriction);
      rerender(<WithdrawalRequestPageClient />);
      expect(screen.getByText(signUpAgain)).toBeVisible();
      expect(screen.getByRole('checkbox')).toBeChecked();
    }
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
  it.each([
    ['asks for the reconsent', refused(403, 'AUTH_RECONSENT_REQUIRED')],
    ['says the account is not restricted', refused(409, 'ACCOUNT_WITHDRAWAL_NOT_RESTRICTED')],
  ])('leaves for the arrival screen when the service %s', async (_name, answer) => {
    sessionIs('authenticated', suspended);
    stubBff({ [REQUEST]: [answer] });
    render(<WithdrawalRequestPageClient />);
    fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button('탈퇴 요청 보내기'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/account'));
  });
});

describe('one measure on a restricted member', () => {
  /** In the page of the member's records, which has the bar, as its route's layout puts it. */
  const measureInPage = (
    <RecordsPageClient openPath="/account/records/measures/sanction.e1">
      <MeasureDetailPageClient id="sanction.e1" />
    </RecordsPageClient>
  );

  it('stands in the restricted frame before the check answers', () => {
    checking(suspended);
    render(measureInPage);
    expect(button('로그아웃')).toBeVisible();
    expect(screen.queryByRole('link', { name: /알림/ })).toBeNull();
  });

  it('stands in the restricted frame, leading back to the restriction', async () => {
    sessionIs('authenticated', suspended);
    const calls = stubBff({ [MEASURE]: [read()] });
    const followNotices = vi.fn(() => new Promise<never>(() => undefined));
    render(
      <NotificationFeedContext value={followNotices}>{measureInPage}</NotificationFeedContext>,
    );
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    expect(followNotices).not.toHaveBeenCalled();
    expect(hrefOf(/정지 안내/)).toBe('/restricted');
    expect(button('로그아웃')).toBeVisible();
    expect(calls.map(({ call }) => call)).toEqual([MEASURE]);
  });
});
