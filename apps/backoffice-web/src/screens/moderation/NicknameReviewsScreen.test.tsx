import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dismissedReviews,
  noReviews,
  openReviews,
  recheckAnswer,
} from '@/ui/__stories__/moderation-fixtures';
import { MEMBER_ID, REVIEW_ITEM_ID } from '@/ui/__stories__/user-fixtures';
import { noteReviewClosed, takeClosedReview } from './closed-reviews';
import { NicknameReviewsScreen } from './NicknameReviewsScreen';

// 닉네임 검토 (operator-access.md OA-R12): the list shows no nickname; opening the member says why and records the view.

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const fetchMock = vi.fn<typeof fetch>();
const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
/** The calls so far as [path, body]. */
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  router.refresh.mockReset();
  takeClosedReview([REVIEW_ITEM_ID]);
});

describe('NicknameReviewsScreen', () => {
  it('opens the member with the purpose, and with the review only while it is open', () => {
    const { rerender } = render(<NicknameReviewsScreen list={openReviews} status="OPEN" />);
    const link = () =>
      within(screen.getByRole('region', { name: '닉네임 검토 목록' })).getByRole('link', {
        name: `회원 ${MEMBER_ID.slice(0, 8)} 열기`,
      });
    expect(link()).toHaveAttribute(
      'href',
      `/users/${MEMBER_ID}?purpose=NICKNAME_REVIEW&review=${REVIEW_ITEM_ID}`,
    );
    rerender(<NicknameReviewsScreen list={dismissedReviews} status="DISMISSED" />);
    expect(link()).toHaveAttribute('href', `/users/${MEMBER_ID}?purpose=NICKNAME_REVIEW`);
  });

  it('checks every nickname again, says the result and reads the list again', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, recheckAnswer));
    render(<NicknameReviewsScreen list={noReviews} status="OPEN" />);
    expect(screen.getByText(/아직 검사한 적이 없습니다\./u)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '다시 검사' }));
    expect(await screen.findByText(/^닉네임 1,284개를 다시 검사했습니다\./u)).toBeInTheDocument();
    expect(calls()).toEqual([['/api/moderation/nickname-reviews/recheck', undefined]]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('says a check that failed and does not read the list again', async () => {
    fetchMock.mockResolvedValueOnce(respond(429, { error: { code: 'rate_limited' } }));
    render(<NicknameReviewsScreen list={openReviews} status="OPEN" />);
    await userEvent.click(screen.getByRole('button', { name: '다시 검사' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('reads a list the browser kept once more when it still offers a review closed in this tab', () => {
    const show = (list = openReviews) =>
      render(<NicknameReviewsScreen list={list} status="OPEN" />).unmount();
    show();
    expect(router.refresh).not.toHaveBeenCalled();
    noteReviewClosed(REVIEW_ITEM_ID);
    // A list without it is as the operator left it.
    show(noReviews);
    expect(router.refresh).not.toHaveBeenCalled();
    show();
    show();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
