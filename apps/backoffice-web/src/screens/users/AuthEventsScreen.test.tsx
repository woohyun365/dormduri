import { startTransition, Suspense, use, useState } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthEventListResponse } from '@repo/shared/backoffice';
import { authEventList } from '@/ui/__stories__/user-fixtures';
import type { AuthEventAddress } from './auth-event-address';
import { AuthEventsScreen } from './AuthEventsScreen';

// 인증 사건 moves as the router moves it: a transition, which keeps what is on the screen until the next page can show. The
// counts take seconds and never come here, so a list that waited for them would never change.

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const never = new Promise<never>(() => undefined);
const empty: AuthEventListResponse = { events: [], nextPage: null };

function Counts({ period, made }: { readonly period: string; readonly made: boolean }) {
  if (!made) use(never);
  return <p>{period} 수</p>;
}
const charts = (period: string, made: boolean) => (
  <Suspense key={period} fallback={<p>집계 중</p>}>
    <Counts period={period} made={made} />
  </Suspense>
);

/** The screen on its last 30 days with its counts made; every address it opens has no events and counts still to make. */
function open(next: { readonly address: AuthEventAddress; readonly period: string }) {
  function Page() {
    const [moved, setMoved] = useState(false);
    router.push.mockImplementation(() => startTransition(() => setMoved(true)));
    return moved ? (
      <AuthEventsScreen {...next} list={empty} charts={charts(next.period, false)} />
    ) : (
      <AuthEventsScreen
        address={{ days: 30 }}
        period="30일"
        list={authEventList}
        charts={charts('30일', true)}
      />
    );
  }
  render(<Page />);
}
const kind = () => screen.getByLabelText<HTMLSelectElement>('종류(목록만)');

afterEach(() => {
  router.push.mockReset();
});

describe('AuthEventsScreen', () => {
  it('shows the list of another kind at once and keeps the counts, which the kind does not change', async () => {
    open({ address: { days: 30, type: 'LOGIN_FAILURE' }, period: '30일' });
    expect(
      within(screen.getByRole('region', { name: '사건 목록' })).getByRole('table'),
    ).toBeVisible();
    await userEvent.selectOptions(kind(), '로그인 실패');
    expect(router.push).toHaveBeenCalledWith('/users/auth-events?days=30&type=LOGIN_FAILURE');
    expect(screen.getByText('이 조건의 사건이 없습니다.')).toBeVisible();
    expect(screen.getByText('30일 수')).toBeVisible();
    expect(kind()).toHaveValue('LOGIN_FAILURE');
  });

  it('takes the counts of the last period away when another period opens', async () => {
    open({ address: { days: 90 }, period: '90일' });
    await act(async () => router.push('/users/auth-events?days=90'));
    expect(await screen.findByText('이 조건의 사건이 없습니다.')).toBeVisible();
    expect(screen.getByText('집계 중')).toBeVisible();
    expect(screen.queryByText('30일 수')).toBeNull();
  });

  it('keeps the chosen kind in the field while its list is on the way', async () => {
    render(
      <AuthEventsScreen address={{ days: 30 }} period="30일" list={authEventList} charts={null} />,
    );
    // A move that has not answered yet: the address, and with it the kind, is still the last one.
    router.push.mockImplementation(() => startTransition(() => never));
    await userEvent.selectOptions(kind(), '로그인 실패');
    expect(kind()).toHaveValue('LOGIN_FAILURE');
  });
});
