import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { loginPathFor } from '@/screens/auth';
import { reportPath } from '@/screens/ui/model/servicePaths';
import { ok, refused, stubBff } from '@/settings/test-support/memberPage';
import RecordsLayout from './RecordsLayout';

// The layout of the member's records stays while they go between the list and the records in it: what it reads again on the
// way back, and where a login from it comes back to.
const router = { replace: vi.fn(), push: vi.fn() };
let segments: string[];
let query: URLSearchParams;
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSelectedLayoutSegments: () => segments,
  useSearchParams: () => query,
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

const OPEN_MEASURES = 'GET /api/enforcements?status=ACTIVE&limit=50';
const OPEN_REPORTS = 'GET /api/reports?progress=OPEN&limit=50';
const ENDED = 'GET /api/reports?progress=RESOLVED&limit=20';
const ENDED_MEASURES = 'GET /api/enforcements?status=ENDED&limit=20';
const YEARS = 'GET /api/records/years';
const report = (id: string) => ({
  id,
  targetType: 'PROFILE',
  targetNickname: `프로필 ${id}`,
  targetWithdrawn: false,
  reason: 'OTHER',
  receivedAt: '2026-12-20T03:00:00.000Z',
  status: 'RESOLVED',
  reviewStartedAt: null,
  closedAt: null,
  outcome: null,
});
const page = (...ids: string[]) =>
  ok({ items: ids.map(report), pageInfo: { hasNextPage: false, nextCursor: null } });
/** The answers beside the reports that have ended, for so many reads. */
const beside = (reads: number) => ({
  ...Object.fromEntries(
    [OPEN_MEASURES, OPEN_REPORTS, ENDED_MEASURES].map((call) => [
      call,
      Array.from({ length: reads }, () => page()),
    ]),
  ),
  [YEARS]: Array.from({ length: reads }, () => ok({ years: [2026] })),
});
const list = () => screen.findByRole('list', { name: '완료' });
const rows = async () => within(await list()).getAllByRole('link');
const layout = () => <RecordsLayout>열린 것</RecordsLayout>;

beforeEach(() => {
  segments = [];
  query = new URLSearchParams();
  router.replace.mockReset();
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(useAuthSession).mockReturnValue({
    status: 'authenticated',
    reconsentRequired: false,
    resume: vi.fn(),
  } as unknown as ReturnType<typeof useAuthSession>);
});

describe('the layout of the records', () => {
  it('shows what ended while a record was read, on the way back to the list', async () => {
    const calls = stubBff({ ...beside(2), [ENDED]: [page('r1'), page('r2', 'r1')] });
    const reads = () => calls.filter(({ call }) => call === ENDED).length;
    const { rerender } = render(layout());
    expect(await rows()).toHaveLength(1);

    segments = ['reports', 'r2'];
    rerender(layout());
    expect(await rows()).toHaveLength(1);
    expect(reads()).toBe(1);

    segments = [];
    rerender(layout());
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    expect(reads()).toBe(2);
  });

  it('keeps what the last way back read when the one before it is answered later', async () => {
    const late = Promise.withResolvers<ReturnType<typeof page>>();
    const calls = stubBff({
      ...beside(3),
      [ENDED]: [page('r1'), late.promise, page('r2', 'r1')],
    });
    const reads = () => calls.filter(({ call }) => call === ENDED).length;
    const { rerender } = render(layout());
    expect(await rows()).toHaveLength(1);
    for (const read of [2, 3]) {
      segments = ['reports', 'r2'];
      rerender(layout());
      segments = [];
      rerender(layout());
      await waitFor(() => expect(reads()).toBe(read));
    }
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    await act(async () => late.resolve(page('r1')));
    expect(await rows()).toHaveLength(2);
  });

  it('keeps every row that was shown when it is read again on the way back', async () => {
    const ids = Array.from({ length: 25 }, (_, index) => `r${index}`);
    const first = () =>
      ok({
        items: ids.slice(0, 20).map(report),
        pageInfo: { hasNextPage: true, nextCursor: 'c1' },
      });
    const calls = stubBff({
      ...beside(2),
      [ENDED]: [first(), first()],
      'GET /api/reports?progress=RESOLVED&cursor=c1&limit=20': [
        page(...ids.slice(20)),
        page(...ids.slice(20)),
      ],
    });
    const { rerender } = render(layout());
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    await waitFor(async () => expect(await rows()).toHaveLength(25));
    const before = calls.length;

    segments = ['reports', 'r2'];
    rerender(layout());
    segments = [];
    rerender(layout());
    await waitFor(() => expect(calls.length).toBe(before + 6));
    await act(async () => undefined);
    expect(await rows()).toHaveLength(25);
  });

  it('reads the tab and the year of the address, and keeps both beside an open record', async () => {
    query = new URLSearchParams('kind=reports&year=2026');
    segments = ['reports', 'r2'];
    const calls = stubBff({
      'GET /api/reports?progress=OPEN&year=2026&limit=50': [page()],
      'GET /api/reports?progress=RESOLVED&year=2026&limit=20': [page('r2')],
      [YEARS]: [ok({ years: [2026, 2025] })],
    });
    render(layout());
    const [row] = await rows();
    expect(row).toHaveAttribute('href', `${reportPath('r2')}?kind=reports&year=2026`);
    expect(calls).toHaveLength(3);
    const tabs = screen.getByRole('navigation', { name: '기록 종류' });
    expect(within(tabs).getByRole('link', { current: 'page' })).toHaveTextContent('신고');
    expect(screen.getByRole('combobox', { name: '기간' })).toHaveTextContent('2026년');
  });

  it('sends a member whose session ended to the login that comes back to the open record', async () => {
    const more = 'GET /api/reports?progress=RESOLVED&cursor=c1&limit=20';
    stubBff({
      ...beside(1),
      [ENDED]: [
        ok({
          items: Array.from({ length: 20 }, (_, index) => report(`r${index}`)),
          pageInfo: { hasNextPage: true, nextCursor: 'c1' },
        }),
      ],
      [more]: [refused(401, 'AUTH_SESSION_INVALID')],
      'POST /api/auth/session/resolve': Array.from({ length: 3 }, () =>
        ok({ status: 'unauthenticated' }),
      ),
    });
    segments = ['reports', 'r2'];
    render(layout());
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(loginPathFor(reportPath('r2'))),
    );
  });
});
