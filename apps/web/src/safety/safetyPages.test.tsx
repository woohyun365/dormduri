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
  const YEARS = 'GET /api/records/years';
  const ENDED_REPORTS = 'GET /api/reports?progress=RESOLVED&limit=20';
  const ENDED_MEASURES = 'GET /api/enforcements?status=ENDED&limit=20';
  const years = (...held: number[]) => ok({ years: held });
  /** The answers of a member's records, all of them empty but the ones given. */
  const records = (given: Parameters<typeof stubBff>[0] = {}) => ({
    [OPEN_MEASURES]: [page([])],
    [OPEN_REPORTS]: [page([])],
    [ENDED_REPORTS]: [page([])],
    [ENDED_MEASURES]: [page([])],
    [YEARS]: [years(2026)],
    ...given,
  });
  const twice = <T,>(answer: () => T) => [answer(), answer()];
  const addresses = (name: string) =>
    within(screen.getByRole('list', { name }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));

  it('reads what is going on to its end, and what has ended of both kinds in one order', async () => {
    stubBff(
      records({
        [OPEN_MEASURES]: [page([measure('e9', 9, 'ACTIVE')])],
        [OPEN_REPORTS]: [page([report('r9', 9, 'RECEIVED')], 'c1')],
        'GET /api/reports?progress=OPEN&cursor=c1&limit=50': [page([report('r8', 8, 'IN_REVIEW')])],
        [ENDED_REPORTS]: [page([report('r3', 3), report('r1', 1)])],
        [ENDED_MEASURES]: [page([measure('e2', 2)])],
      }),
    );
    render(<RecordsPageClient />);
    await screen.findByRole('list', { name: '완료' });
    expect(addresses('진행 중')).toEqual([
      '/account/records/measures/e9',
      '/account/records/reports/r9',
      '/account/records/reports/r8',
    ]);
    expect(addresses('완료')).toEqual([
      '/account/records/reports/r3',
      '/account/records/measures/e2',
      '/account/records/reports/r1',
    ]);
  });

  it('asks a tab for its own kind and the year, and keeps the rows before until they are read', async () => {
    const late = Promise.withResolvers<ReturnType<typeof page>>();
    const calls = stubBff(
      records({
        [ENDED_REPORTS]: [page([report('r1', 1)])],
        [ENDED_MEASURES]: [page([measure('e2', 2)])],
        [YEARS]: [years(2026, 2025), years(2026, 2025)],
        'GET /api/reports?progress=OPEN&year=2025&limit=50': [page([])],
        'GET /api/reports?progress=RESOLVED&year=2025&limit=20': [late.promise],
      }),
    );
    const { rerender } = render(<RecordsPageClient />);
    await screen.findByRole('link', { name: /프로필 r1/ });
    const before = calls.length;

    rerender(<RecordsPageClient filter={{ kind: 'reports', year: 2025 }} />);
    await waitFor(() => expect(calls.length).toBe(before + 3));
    expect(calls.slice(before).map(({ call }) => call)).toEqual([
      'GET /api/reports?progress=OPEN&year=2025&limit=50',
      'GET /api/reports?progress=RESOLVED&year=2025&limit=20',
      YEARS,
    ]);
    expect(screen.getByRole('link', { name: /프로필 r1/ })).toBeVisible();

    await act(async () => late.resolve(page([report('r0', 1)])));
    expect(await screen.findByRole('link', { name: /프로필 r0/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /프로필 r1/ })).toBeNull();
  });

  it('leads to the address of the year pressed, with the tab it was pressed under', async () => {
    stubBff({
      [OPEN_REPORTS]: [page([])],
      [ENDED_REPORTS]: [page([report('r1', 1)])],
      [YEARS]: [years(2026, 2025)],
    });
    render(<RecordsPageClient filter={{ kind: 'reports', year: null }} />);
    fireEvent.click(await screen.findByRole('combobox', { name: '기간' }));
    fireEvent.click(screen.getByRole('option', { name: '2025년' }));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith(
        '/account/records?kind=reports&year=2025',
        { scroll: false },
      ),
    );
  });

  it('shows twenty more from the press, reading on only when it has to', async () => {
    const reports = Array.from({ length: 25 }, (_, index) => ({
      ...report(`r${index}`, 1),
      receivedAt: new Date(Date.parse(at(20)) - index * 60_000).toISOString(),
    }));
    stubBff(
      records({
        [ENDED_REPORTS]: [page(reports.slice(0, 20), 'c1')],
        'GET /api/reports?progress=RESOLVED&cursor=c1&limit=20': [offline, page(reports.slice(20))],
      }),
    );
    render(<RecordsPageClient />);
    await screen.findByRole('link', { name: /프로필 r19/ });

    fireEvent.click(button('더 보기'));
    expect(await screen.findByRole('alert')).toHaveTextContent('다음 기록을 불러오지 못했어요');
    expect(screen.getByRole('link', { name: /프로필 r19/ })).toBeVisible();

    fireEvent.click(button('더 보기'));
    const first = await screen.findByRole('link', { name: /프로필 r20/ });
    await waitFor(() => expect(first).toHaveFocus());
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('asks for the next ones once however often it is pressed', async () => {
    const reports = Array.from({ length: 20 }, (_, index) => report(`r${index}`, 1));
    const next = Promise.withResolvers<ReturnType<typeof page>>();
    const more = 'GET /api/reports?progress=RESOLVED&cursor=c1&limit=20';
    const calls = stubBff(
      records({ [ENDED_REPORTS]: [page(reports, 'c1')], [more]: [next.promise, offline] }),
    );
    render(<RecordsPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    fireEvent.click(await screen.findByRole('button', { name: '불러오는 중' }));
    await act(async () => next.resolve(page([report('r20', 1)])));
    expect(await screen.findByRole('link', { name: /프로필 r20/ })).toBeVisible();
    expect(calls.filter(({ call }) => call === more)).toHaveLength(1);
  });

  it('reads the ended records again after they failed', async () => {
    stubBff({
      [OPEN_MEASURES]: twice(() => page([])),
      [OPEN_REPORTS]: twice(() => page([])),
      [ENDED_REPORTS]: [refused(503, 'X'), page([report('r1', 1)])],
      [ENDED_MEASURES]: twice(() => page([])),
      [YEARS]: twice(() => years(2026)),
    });
    render(<RecordsPageClient />);
    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByRole('link', { name: /프로필 r1/ })).toBeVisible();
  });

  it('goes on reading ended records the service did not answer for, and says no failure', async () => {
    const calls = stubBff({
      [OPEN_MEASURES]: twice(() => page([])),
      [OPEN_REPORTS]: twice(() => page([])),
      [ENDED_REPORTS]: [offline, page([report('r1', 1)])],
      [ENDED_MEASURES]: twice(() => page([])),
      [YEARS]: twice(() => years(2026)),
    });
    render(<RecordsPageClient />);
    const asked = () => calls.filter(({ call }) => call === ENDED_REPORTS).length;
    await waitFor(() => expect(asked()).toBe(1));
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull();

    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByRole('link', { name: /프로필 r1/ })).toBeVisible();
    expect(asked()).toBe(2);
  });

  it('answers a press for more while the records are not reached, and goes on by itself', async () => {
    act(() => tellSession(signedIn() as Parameters<typeof tellSession>[0]));
    const reports = Array.from({ length: 20 }, (_, index) => report(`r${index}`, 1));
    const first = () => page(reports, 'c1');
    const empty = () => Array.from({ length: 4 }, () => page([]));
    const calls = stubBff({
      [OPEN_MEASURES]: empty(),
      [OPEN_REPORTS]: empty(),
      [ENDED_REPORTS]: [first(), offline, offline, first()],
      [ENDED_MEASURES]: empty(),
      [YEARS]: Array.from({ length: 4 }, () => years(2026)),
    });
    const { unmount } = render(<RecordsPageClient />);
    await screen.findByRole('link', { name: /프로필 r19/ });
    unmount();

    render(<RecordsPageClient />);
    const asked = () => calls.filter(({ call }) => call === ENDED_REPORTS).length;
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
    stubBff(records({ [OPEN_REPORTS]: [refused(503, 'X')] }));
    render(<RecordsPageClient />);
    expect(await screen.findByRole('button', { name: '다시 불러오기' })).toBeVisible();
    expect(screen.queryByText('아직 기록이 없어요')).toBeNull();
  });

  it('sends a member whose session ended to the login that comes back here', async () => {
    const gone = () => [refused(401, 'AUTH_SESSION_INVALID')];
    stubBff({
      [OPEN_MEASURES]: gone(),
      [OPEN_REPORTS]: gone(),
      [ENDED_REPORTS]: gone(),
      [ENDED_MEASURES]: gone(),
      [YEARS]: gone(),
      [SESSION]: Array.from({ length: 5 }, () => ok({ status: 'unauthenticated' })),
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
