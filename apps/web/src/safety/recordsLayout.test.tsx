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
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSelectedLayoutSegments: () => segments,
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

const SUMMARY = 'GET /api/records/summary';
const ENDED = 'GET /api/reports?progress=RESOLVED&seasonId=s2&limit=20';
const ENDED_MEASURES = 'GET /api/enforcements?status=ENDED&seasonId=s2&limit=20';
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
const summary = (reportCount: number) =>
  ok({
    seasons: [{ seasonId: 's2', seasonLabel: '이번 시즌', reportCount, enforcementCount: 0 }],
    outsideSeason: { reportCount: 0, enforcementCount: 0 },
  });
const going = () => ({
  'GET /api/enforcements?status=ACTIVE&limit=50': [page(), page()],
  'GET /api/reports?progress=OPEN&limit=50': [page(), page()],
});
const season = () => screen.findByRole('button', { name: /이번 시즌/ });
const layout = () => <RecordsLayout>열린 것</RecordsLayout>;

beforeEach(() => {
  segments = [];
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
  it('shows in an open season what ended while a record was read, on the way back to the list', async () => {
    const calls = stubBff({
      ...going(),
      [SUMMARY]: [summary(1), summary(2)],
      [ENDED]: [page('r1'), page('r2', 'r1')],
      [ENDED_MEASURES]: [page(), page()],
    });
    const reads = () => calls.filter(({ call }) => call === ENDED).length;
    const { rerender } = render(layout());
    fireEvent.click(await season());
    const list = () => screen.getByRole('list', { name: '이번 시즌' });
    await waitFor(() => expect(within(list()).getAllByRole('link')).toHaveLength(1));

    segments = ['reports', 'r2'];
    rerender(layout());
    expect(within(list()).getAllByRole('link')).toHaveLength(1);
    expect(reads()).toBe(1);

    segments = [];
    rerender(layout());
    await waitFor(() => expect(within(list()).getAllByRole('link')).toHaveLength(2));
    expect(reads()).toBe(2);
  });

  it('keeps what the last way back read when the one before it is answered later', async () => {
    const late = Promise.withResolvers<ReturnType<typeof page>>();
    const calls = stubBff({
      ...going(),
      'GET /api/enforcements?status=ACTIVE&limit=50': [page(), page(), page()],
      'GET /api/reports?progress=OPEN&limit=50': [page(), page(), page()],
      [SUMMARY]: [summary(1), summary(2), summary(2)],
      [ENDED]: [page('r1'), late.promise, page('r2', 'r1')],
      [ENDED_MEASURES]: [page(), page(), page()],
    });
    const reads = () => calls.filter(({ call }) => call === ENDED).length;
    const { rerender } = render(layout());
    fireEvent.click(await season());
    const list = () => screen.getByRole('list', { name: '이번 시즌' });
    await waitFor(() => expect(within(list()).getAllByRole('link')).toHaveLength(1));
    for (const read of [2, 3]) {
      segments = ['reports', 'r2'];
      rerender(layout());
      segments = [];
      rerender(layout());
      await waitFor(() => expect(reads()).toBe(read));
    }
    await waitFor(() => expect(within(list()).getAllByRole('link')).toHaveLength(2));
    await act(async () => late.resolve(page('r1')));
    expect(within(list()).getAllByRole('link')).toHaveLength(2);
  });

  it('sends a member whose session ended to the login that comes back to the open record', async () => {
    stubBff({
      ...going(),
      [SUMMARY]: [summary(1)],
      [ENDED]: [refused(401, 'AUTH_SESSION_INVALID')],
      [ENDED_MEASURES]: [refused(401, 'AUTH_SESSION_INVALID')],
      'POST /api/auth/session/resolve': Array.from({ length: 3 }, () =>
        ok({ status: 'unauthenticated' }),
      ),
    });
    segments = ['reports', 'r2'];
    render(layout());
    fireEvent.click(await season());
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(loginPathFor(reportPath('r2'))),
    );
  });
});
