import type { EnforcementNotice, ReportDetail, ReportListItem } from '@repo/safety-contract';
import type { SupportTicketResponse } from '@repo/shared/support';
import type { BlockListItem } from '@repo/shared/social-safety/block';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { tellSession } from '@/auth/pageMemory';
import { expectDone } from '@/done/test-support/expectDone';
import { fakeFeed } from '@/notifications/test-support/fakeFeed';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import InquiryDetailPageClient from '@/support/InquiryDetailPageClient';
import { signedIn } from '@/test/member-bff';
import BlocksPageClient from './BlocksPageClient';
import MeasureDetailPageClient from './MeasureDetailPageClient';
import RecordsPageClient from './RecordsPageClient';
import ReportDetailPageClient from './ReportDetailPageClient';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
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

const SESSION = 'POST /api/auth/session/resolve';
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T03:00:00.000Z`;
const button = (name: string | RegExp) => screen.getByRole('button', { name });

function report(id: string, day: number, status: ReportListItem['status'] = 'RESOLVED') {
  return {
    id,
    targetType: 'PROFILE',
    targetNickname: `프로필 ${id}`,
    targetWithdrawn: false,
    reason: 'OTHER',
    receivedAt: at(day),
    status,
    reviewStartedAt: null,
    closedAt: null,
    outcome: null,
  } satisfies ReportListItem;
}
function measure(id: string, day: number, status: EnforcementNotice['status'] = 'ENDED') {
  return {
    id,
    actionType: 'WARNING',
    reasonCategory: 'OTHER',
    status,
    seasonLabel: '이번 시즌',
    scope: 'RECORD_ONLY',
    policyBasis: 'SERVICE_RULE_VIOLATION',
    effectiveFrom: at(day),
    effectiveUntil: null,
    createdAt: at(day),
  } satisfies EnforcementNotice;
}
const page = (items: readonly unknown[], nextCursor: string | null = null) =>
  ok({ items, pageInfo: { hasNextPage: nextCursor !== null, nextCursor } });

beforeEach(() => {
  sessionIs('authenticated');
  mockReplace.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('the record of reports and measures', () => {
  const OPEN_MEASURES = 'GET /api/enforcements?status=ACTIVE&limit=50';
  const OPEN_REPORTS = 'GET /api/reports?progress=OPEN&limit=50';
  const SUMMARY = 'GET /api/records/summary';
  const endedReports = (filter: string) => `GET /api/reports?progress=RESOLVED&${filter}&limit=20`;
  const endedMeasures = (filter: string) => `GET /api/enforcements?status=ENDED&${filter}&limit=20`;
  const summary = (reportCount: number, enforcementCount: number, outside = 0) =>
    ok({
      seasons: [{ seasonId: 's2', seasonLabel: '이번 시즌', reportCount, enforcementCount }],
      outsideSeason: { reportCount: outside, enforcementCount: 0 },
    });

  const line = (name: RegExp) => screen.findByRole('button', { name });
  /** The page with the season's line pressed: it starts folded. */
  const openSeason = async () => {
    const page = render(<RecordsPageClient />);
    fireEvent.click(await line(/이번 시즌/));
    return page;
  };

  it('reads what is going on to its end, and a season only once its line is opened', async () => {
    const calls = stubBff({
      [OPEN_MEASURES]: [page([measure('e9', 9, 'ACTIVE')])],
      [OPEN_REPORTS]: [page([report('r9', 9, 'RECEIVED')], 'c1')],
      'GET /api/reports?progress=OPEN&cursor=c1&limit=50': [page([report('r8', 8, 'IN_REVIEW')])],
      [SUMMARY]: [summary(1, 1, 1)],
      [endedReports('seasonId=s2')]: [page([report('r1', 1)])],
      [endedMeasures('seasonId=s2')]: [page([measure('e2', 2)])],
      [endedReports('seasonScope=OUTSIDE_SEASON')]: [page([report('r0', 1)])],
      [endedMeasures('seasonScope=OUTSIDE_SEASON')]: [page([])],
    });
    render(<RecordsPageClient />);
    expect(await line(/이번 시즌/)).toHaveAttribute('aria-expanded', 'false');
    expect(calls.filter(({ call }) => call.includes('RESOLVED') || call.includes('ENDED'))).toEqual(
      [],
    );

    fireEvent.click(button(/이번 시즌/));
    const season = await screen.findByRole('list', { name: '이번 시즌' });
    expect(
      within(season)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/account/records/measures/e2', '/account/records/reports/r1']);
    expect(
      within(screen.getByRole('list', { name: '처리 중인 신고' })).getAllByRole('link'),
    ).toHaveLength(2);
    expect(calls.filter(({ call }) => call.includes('OUTSIDE_SEASON'))).toEqual([]);

    fireEvent.click(button(/시즌 밖/));
    expect(await screen.findByRole('link', { name: /프로필 r0/ })).toBeVisible();
  });

  it('shows twenty more of a season from the press, reading on only when it has to', async () => {
    const reports = Array.from({ length: 25 }, (_, index) => ({
      ...report(`r${index}`, 1),
      receivedAt: new Date(Date.parse(at(20)) - index * 60_000).toISOString(),
    }));
    const next = 'GET /api/reports?progress=RESOLVED&seasonId=s2&cursor=c1&limit=20';
    stubBff({
      [OPEN_MEASURES]: [page([])],
      [OPEN_REPORTS]: [page([])],
      [SUMMARY]: [summary(25, 0)],
      [endedReports('seasonId=s2')]: [page(reports.slice(0, 20), 'c1')],
      [endedMeasures('seasonId=s2')]: [page([])],
      [next]: [offline, page(reports.slice(20))],
    });
    await openSeason();
    await screen.findByRole('link', { name: /프로필 r19/ });

    fireEvent.click(button('더 보기'));
    expect(await screen.findByRole('alert')).toHaveTextContent('다음 기록을 불러오지 못했어요');
    expect(screen.getByRole('link', { name: /프로필 r19/ })).toBeVisible();

    fireEvent.click(button('더 보기'));
    const first = await screen.findByRole('link', { name: /프로필 r20/ });
    await waitFor(() => expect(first).toHaveFocus());
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('reads a season again from its own line after it failed', async () => {
    stubBff({
      [OPEN_MEASURES]: [page([])],
      [OPEN_REPORTS]: [page([])],
      [SUMMARY]: [summary(1, 0)],
      [endedReports('seasonId=s2')]: [refused(503, 'X'), page([report('r1', 1)])],
      [endedMeasures('seasonId=s2')]: [page([]), page([])],
    });
    await openSeason();
    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByRole('link', { name: /프로필 r1/ })).toBeVisible();
  });

  it('goes on reading a season the service did not answer for, and says no failure', async () => {
    const calls = stubBff({
      [OPEN_MEASURES]: [page([])],
      [OPEN_REPORTS]: [page([])],
      [SUMMARY]: [summary(1, 0)],
      [endedReports('seasonId=s2')]: [offline, page([report('r1', 1)])],
      [endedMeasures('seasonId=s2')]: [page([]), page([])],
    });
    await openSeason();
    const asked = () => calls.filter(({ call }) => call === endedReports('seasonId=s2')).length;
    await waitFor(() => expect(asked()).toBe(1));
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull();

    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByRole('link', { name: /프로필 r1/ })).toBeVisible();
    expect(asked()).toBe(2);
  });

  it('answers a press for more while the season itself is not reached, and goes on by itself', async () => {
    act(() => tellSession(signedIn() as Parameters<typeof tellSession>[0]));
    const reports = Array.from({ length: 20 }, (_, index) => report(`r${index}`, 1));
    const first = () => page(reports, 'c1');
    const calls = stubBff({
      [OPEN_MEASURES]: [page([]), page([])],
      [OPEN_REPORTS]: [page([]), page([])],
      [SUMMARY]: [summary(25, 0), summary(25, 0)],
      [endedReports('seasonId=s2')]: [first(), offline, offline, first()],
      [endedMeasures('seasonId=s2')]: Array.from({ length: 4 }, () => page([])),
    });
    const { unmount } = await openSeason();
    await screen.findByRole('link', { name: /프로필 r19/ });
    unmount();

    await openSeason();
    const asked = () => calls.filter(({ call }) => call === endedReports('seasonId=s2')).length;
    await waitFor(() => expect(asked()).toBe(2));
    fireEvent.click(button('더 보기'));
    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByRole('alert')).toHaveTextContent('다음 기록을 불러오지 못했어요');
    expect(screen.getByRole('link', { name: /프로필 r19/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull();

    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(asked()).toBe(4);
  });

  it('says the whole page could not be read when one part failed', async () => {
    stubBff({
      [OPEN_MEASURES]: [page([])],
      [OPEN_REPORTS]: [refused(503, 'X')],
      [SUMMARY]: [summary(0, 0)],
    });
    render(<RecordsPageClient />);
    expect(await screen.findByRole('button', { name: '다시 불러오기' })).toBeVisible();
    expect(screen.queryByText('아직 기록이 없어요')).toBeNull();
  });

  it('sends a member whose session ended to the login that comes back here', async () => {
    const gone = () => refused(401, 'AUTH_SESSION_INVALID');
    stubBff({
      [OPEN_MEASURES]: [gone()],
      [OPEN_REPORTS]: [gone()],
      [SUMMARY]: [gone()],
      [SESSION]: Array.from({ length: 3 }, () => ok({ status: 'unauthenticated' })),
    });
    render(<RecordsPageClient />);
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/login?next=%2Faccount%2Frecords'),
    );
  });
});

const reportDetail: ReportDetail = {
  ...report('r1', 1),
  reviewStartedAt: null,
  closedAt: at(3),
  outcome: 'NO_ACTION',
  submission: {
    detail: '설명',
    optionalActionResult: null,
    seasonId: null,
    seasonLabel: null,
  },
  appeal: null,
};

describe('one record', () => {
  it('draws the report and the measure the address names', async () => {
    stubBff({
      'GET /api/reports/r1': [ok({ report: reportDetail })],
      'GET /api/enforcements/sanction.e1': [
        ok({ notice: { ...measure('sanction.e1', 1), appeal: null } }),
      ],
    });
    const { unmount } = render(<ReportDetailPageClient id="r1" />);
    expect(
      await screen.findByRole('heading', { level: 1, name: '프로필 r1님 프로필 신고' }),
    ).toBeVisible();
    unmount();
    render(<MeasureDetailPageClient id="sanction.e1" />);
    expect(await screen.findByRole('link', { name: /^이의 신청하기/ })).toHaveAttribute(
      'href',
      '/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=sanction.e1',
    );
  });

  // Whichever way the member came to it (notification-inbox.md NI-R19).
  it('marks the notifications of the record read, up to what the page shows', async () => {
    const ended = {
      ...measure('sanction.e2', 1),
      closure: 'REVOKED' as const,
      appeal: null,
    };
    stubBff({
      'GET /api/reports/r1': [ok({ report: reportDetail })],
      'GET /api/enforcements/sanction.e1': [
        ok({ notice: { ...measure('sanction.e1', 1), appeal: null } }),
      ],
      'GET /api/enforcements/sanction.e2': [ok({ notice: ended })],
    });
    const feed = fakeFeed(1);
    const marks = async (record: ReactElement) => {
      feed.markSeen.mockClear();
      const { unmount } = render(record, { wrapper: feed.wrapper });
      await waitFor(() => expect(feed.markSeen).toHaveBeenCalledOnce());
      unmount();
      return feed.markSeen.mock.calls;
    };
    expect(await marks(<ReportDetailPageClient id="r1" />)).toEqual([
      [{ target: { type: 'REPORT', id: 'r1' }, through: at(3) }],
    ]);
    expect(await marks(<MeasureDetailPageClient id="sanction.e1" />)).toEqual([
      [{ target: { type: 'ENFORCEMENT', id: 'sanction.e1' }, through: at(1) }],
    ]);
    expect(await marks(<MeasureDetailPageClient id="sanction.e2" />)).toEqual([
      [{ target: { type: 'ENFORCEMENT', id: 'sanction.e2' }, through: '9999-12-31T23:59:59.999Z' }],
    ]);
  });

  it('marks nothing with what the tab kept until the service has answered', async () => {
    act(() => tellSession(signedIn() as Parameters<typeof tellSession>[0]));
    const slow = Promise.withResolvers<ReturnType<typeof ok>>();
    stubBff({ 'GET /api/reports/r1': [ok({ report: reportDetail }), slow.promise] });
    const feed = fakeFeed(1);
    const title = { level: 1, name: '프로필 r1님 프로필 신고' };
    const first = render(<ReportDetailPageClient id="r1" />, { wrapper: feed.wrapper });
    await screen.findByRole('heading', title);
    await waitFor(() => expect(feed.markSeen).toHaveBeenCalledOnce());
    first.unmount();

    feed.markSeen.mockClear();
    render(<ReportDetailPageClient id="r1" />, { wrapper: feed.wrapper });
    expect(await screen.findByRole('heading', title)).toBeVisible();
    await act(async () => undefined);
    expect(feed.markSeen).not.toHaveBeenCalled();
    await act(async () => slow.resolve(ok({ report: reportDetail })));
    await waitFor(() => expect(feed.markSeen).toHaveBeenCalledOnce());
  });

  it("reads a record that is gone or another member's as not found, and any other failure as one to try again", async () => {
    stubBff({
      'GET /api/reports/r1': [refused(404, 'NOT_FOUND')],
      'GET /api/enforcements/e1': [refused(404, 'NOT_FOUND')],
      'GET /api/reports/r2': [refused(500, 'INTERNAL')],
    });
    const { unmount } = render(<ReportDetailPageClient id="r1" />);
    expect(await screen.findByRole('heading', { name: '신고를 찾을 수 없어요' })).toBeVisible();
    unmount();
    const { unmount: unmountMeasure } = render(<MeasureDetailPageClient id="e1" />);
    expect(await screen.findByRole('heading', { name: '조치를 찾을 수 없어요' })).toBeVisible();
    unmountMeasure();
    render(<ReportDetailPageClient id="r2" />);
    expect(await screen.findByRole('button', { name: '다시 불러오기' })).toBeVisible();
  });
});

describe('the block list', () => {
  const LIST = 'GET /api/blocks';
  const MORE = 'GET /api/blocks?cursor=c1';
  const unblockCall = (id: string) => `DELETE /api/blocks/u-${id}`;
  const block = (id: string, displayName: string | null = `회원 ${id}`): BlockListItem => ({
    id,
    blockedUserId: `u-${id}`,
    blockedAt: at(1),
    note: null,
    visibility: displayName === null ? 'NO_LONGER_VISIBLE' : 'VISIBLE',
    displayName,
  });
  const blocks = (items: readonly BlockListItem[], nextCursor: string | null = null) =>
    ok({
      items,
      pageInfo: { hasNextPage: nextCursor !== null, nextCursor },
      emptyState: null,
      serverTime: at(20),
    });
  const unblocked = () => ok({ deleted: true, listMetadata: { serverTime: at(20) } });
  const row = (name: string) => screen.findByRole('button', { name: `차단 해제: ${name}` });
  const question = () => screen.getByRole('alertdialog', { name: '차단을 해제할까요?' });
  const answer = (name: string) =>
    within(question()).getByRole('button', { name: `차단 해제: ${name}` });
  /** Presses the row's button and answers the question it asks. */
  const askFor = async (name: string) => {
    fireEvent.click(await row(name));
    fireEvent.click(answer(name));
  };

  it('takes the unblocked member off the list and moves the focus to the title', async () => {
    const calls = stubBff({
      [LIST]: [blocks([block('a'), block('b')])],
      [unblockCall('a')]: [unblocked()],
    });
    render(<BlocksPageClient />);
    await askFor('회원 a');
    await expectDone('회원 a님 차단을 해제했어요');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('button', { name: /회원 a/ })).toBeNull();
    expect(button(/회원 b/)).toBeVisible();
    expect(calls.at(-1)).toEqual({ call: unblockCall('a'), body: {} });
  });

  it.each([
    [offline, /네트워크를 확인한 뒤/],
    [refused(500, 'INTERNAL'), /잠시 후 다시 시도해 주세요/],
  ])('closes the question, keeps the row and says why it could not (%#)', async (reply, words) => {
    stubBff({ [LIST]: [blocks([block('a')])], [unblockCall('a')]: [reply, unblocked()] });
    render(<BlocksPageClient />);
    await askFor('회원 a');
    const reason = await screen.findByRole('alert');
    expect(reason).toHaveTextContent(words);
    await waitFor(() => expect(reason).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await askFor('회원 a');
    expect(await screen.findByText('차단한 회원이 없어요')).toBeVisible();
    expect(screen.queryByText(words)).toBeNull();
  });

  it.each([
    ['취소', () => fireEvent.click(within(question()).getByRole('button', { name: '취소' }))],
    ['Esc', () => fireEvent(question(), new Event('cancel', { cancelable: true }))],
  ])(
    'gives the focus back to the pressed row when %s puts the question away',
    async (_how, leave) => {
      const calls = stubBff({ [LIST]: [blocks([block('a'), block('b')])] });
      render(<BlocksPageClient />);
      const pressed = await row('회원 b');
      act(() => pressed.focus());
      fireEvent.click(pressed);
      expect(within(question()).getByRole('button', { name: '취소' })).toHaveFocus();
      leave();
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(pressed).toHaveFocus();
      expect(calls).toHaveLength(1);
    },
  );

  it('says a failure under the row that was pressed, not over the list', async () => {
    stubBff({
      [LIST]: [blocks([block('a'), block('b')])],
      [unblockCall('b')]: [refused(500, 'INTERNAL')],
    });
    render(<BlocksPageClient />);
    await askFor('회원 b');
    const reason = await screen.findByRole('alert');
    expect(reason.closest('li')).toBe((await row('회원 b')).closest('li'));
  });

  it('runs one unblocking at a time', async () => {
    const running = Promise.withResolvers<ReturnType<typeof unblocked>>();
    const calls = stubBff({
      [LIST]: [blocks([block('a'), block('b')])],
      [unblockCall('a')]: [running.promise],
    });
    render(<BlocksPageClient />);
    await askFor('회원 a');
    for (const held of within(question()).getAllByRole('button')) {
      expect(held).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(held);
    }
    fireEvent.keyDown(question(), { key: 'Escape' });
    expect(question()).toBeVisible();
    expect(calls).toHaveLength(2);
    await act(async () => running.resolve(unblocked()));
    await expectDone('회원 a님 차단을 해제했어요');
    fireEvent.click(await row('회원 b'));
    expect(answer('회원 b')).not.toHaveAttribute('aria-disabled');
  });

  it('brings the next ones when the last card read was unblocked', async () => {
    stubBff({
      [LIST]: [blocks([block('a')], 'c1')],
      [unblockCall('a')]: [unblocked()],
      [MORE]: [blocks([block('b')])],
    });
    render(<BlocksPageClient />);
    await askFor('회원 a');
    expect(await screen.findByRole('button', { name: /회원 b/ })).toBeVisible();
    expect(screen.queryByText('차단한 회원이 없어요')).toBeNull();
  });

  it.each([['the unblocking'], ['the next page']])(
    'reads the next page once when 더 보기 was pressed while the last card unblocks (%s answers first)',
    async (first) => {
      const ending = Promise.withResolvers<ReturnType<typeof unblocked>>();
      const reading = Promise.withResolvers<ReturnType<typeof blocks>>();
      const calls = stubBff({
        [LIST]: [blocks([block('a')], 'c1')],
        [unblockCall('a')]: [ending.promise],
        [MORE]: [reading.promise, blocks([block('b')])],
      });
      render(<BlocksPageClient />);
      await askFor('회원 a');
      fireEvent.click(button('더 보기'));
      const answers = [
        () => ending.resolve(unblocked()),
        () => reading.resolve(blocks([block('b')])),
      ];
      for (const reply of first === 'the unblocking' ? answers : answers.reverse())
        await act(async () => reply());
      await expectDone('회원 a님 차단을 해제했어요');
      expect(screen.getAllByRole('button', { name: /회원 b/ })).toHaveLength(1);
      expect(calls.filter(({ call }) => call === MORE)).toHaveLength(1);
    },
  );

  it('reads no page again when two were read while the last card unblocks', async () => {
    const ending = Promise.withResolvers<ReturnType<typeof unblocked>>();
    const calls = stubBff({
      [LIST]: [blocks([block('a')], 'c1')],
      [unblockCall('a')]: [ending.promise],
      [MORE]: [blocks([block('b')], 'c2'), blocks([block('b')], 'c2')],
      'GET /api/blocks?cursor=c2': [blocks([block('c')])],
    });
    render(<BlocksPageClient />);
    await askFor('회원 a');
    fireEvent.click(button('더 보기'));
    await screen.findByRole('button', { name: /회원 b/ });
    fireEvent.click(button('더 보기'));
    await screen.findByRole('button', { name: /회원 c/ });
    await act(async () => ending.resolve(unblocked()));
    await expectDone('회원 a님 차단을 해제했어요');
    expect(calls.filter(({ call }) => call === MORE)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /회원 [bc]/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('moves the focus to the first new card when a card left while the next page was read', async () => {
    const reading = Promise.withResolvers<ReturnType<typeof blocks>>();
    stubBff({
      [LIST]: [blocks([block('a'), block('b')], 'c1')],
      [unblockCall('a')]: [unblocked()],
      [MORE]: [reading.promise],
    });
    render(<BlocksPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    await askFor('회원 a');
    await expectDone('회원 a님 차단을 해제했어요');
    await act(async () => reading.resolve(blocks([block('c'), block('d')])));
    await waitFor(() => expect(button(/회원 c/)).toHaveFocus());
  });

  it('adds the next page under the list and moves the focus to its first card', async () => {
    stubBff({
      [LIST]: [blocks([block('a')], 'c1')],
      [MORE]: [refused(503, 'X'), blocks([block('b', null)])],
    });
    render(<BlocksPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    expect(await screen.findByText('다음 차단 목록을 불러오지 못했어요')).toBeVisible();
    fireEvent.click(button('더 보기'));
    const next = await screen.findByRole('button', { name: /더 이상 볼 수 없는 회원/ });
    await waitFor(() => expect(next).toHaveFocus());
  });
});

describe('the record an appeal is about', () => {
  const ticket: SupportTicketResponse = {
    id: 't1',
    category: 'APPEAL',
    subject: '다시 봐 주세요',
    status: 'OPEN',
    relatedEntityId: 'r1',
    appealCategory: 'REPORT_RESULT',
    emailReplyConsent: false,
    lastMessageAt: at(4),
    closedAt: null,
    createdAt: at(4),
    updatedAt: at(4),
  };
  const inquiry = (patch: Partial<SupportTicketResponse> = {}) =>
    ok({
      ticket: { ...ticket, ...patch },
      messages: [
        { id: 'm1', ticketId: 't1', senderType: 'USER', createdAt: at(4), body: '처음 글' },
      ],
    });
  const TICKET = 'GET /api/support/tickets/t1';

  it.each([
    [
      'report',
      inquiry(),
      { 'GET /api/reports/r1': [ok({ report: reportDetail })] },
      '/account/records/reports/r1',
      /프로필 · 프로필 r1님 신고/,
    ],
    [
      'measure',
      inquiry({ appealCategory: 'SANCTION', relatedEntityId: 'sanction.e1' }),
      {
        'GET /api/enforcements/sanction.e1': [
          ok({ notice: { ...measure('sanction.e1', 1), appeal: null } }),
        ],
      },
      '/account/records/measures/sanction.e1',
      /경고/,
    ],
  ])('leads from the inquiry to its %s', async (_name, answer, record, path, title) => {
    stubBff({ [TICKET]: [answer], ...record });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    expect(await screen.findByRole('link', { name: title })).toHaveAttribute('href', path);
  });

  it.each([refused(404, 'NOT_FOUND'), refused(500, 'X')])(
    'keeps the inquiry and says only the kind when the record cannot be read (%#)',
    async (reply) => {
      const calls = stubBff({ [TICKET]: [inquiry()], 'GET /api/reports/r1': [reply] });
      render(<InquiryDetailPageClient id="t1" justSent={false} />);
      await waitFor(() => expect(calls).toHaveLength(2));
      const about = await screen.findByRole('list', { name: '이의 신청한 신고 결과' });
      expect(about).toHaveTextContent('신고 처리 결과');
      expect(within(about).queryByRole('link')).toBeNull();
      expect(screen.getByText('처음 글')).toBeVisible();
    },
  );

  it('reads no record for another kind of inquiry', async () => {
    const calls = stubBff({
      [TICKET]: [inquiry({ category: 'BUG', appealCategory: null, relatedEntityId: null })],
    });
    render(<InquiryDetailPageClient id="t1" justSent={false} />);
    await screen.findByText('처음 글');
    expect(calls).toHaveLength(1);
  });
});
