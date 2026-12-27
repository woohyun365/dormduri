import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { earlierAccounts, noEarlierAccounts } from '@/ui/__stories__/report-fixtures';
import { MEMBER_ID } from '@/ui/__stories__/user-fixtures';
import { EarlierAccounts } from './EarlierAccounts';

// The measures of the accounts a member had before (operator-access.md OA-R12): the read is recorded, so it happens once
// with the purpose the member was opened with.

const fetchMock = vi.fn<typeof fetch>();
const CARD = { name: '전 계정의 제재 이력' };
const show = () => render(<EarlierAccounts userId={MEMBER_ID} purpose="REPORT_REVIEW" />);

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
});

describe('the earlier accounts of a member', () => {
  it('are read once and show the kind, state and times of each measure', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(earlierAccounts));
    const { rerender } = show();
    const card = await screen.findByRole('region', CARD);
    rerender(<EarlierAccounts userId={MEMBER_ID} purpose="REPORT_REVIEW" />);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`/api/users/${MEMBER_ID}/earlier-accounts`);
    expect(JSON.parse(String(init?.body))).toEqual({ purpose: 'REPORT_REVIEW' });

    const [last, first] = within(card).getAllByRole('table');
    expect(within(last!).getAllByRole('row').slice(1)).toHaveLength(2);
    expect(within(last!).getByRole('row', { name: /이용 정지/u })).toHaveTextContent('끝남');
    expect(within(first!).getByRole('row', { name: /경고/u })).toHaveTextContent('기록됨');
    expect(
      within(card)
        .getAllByRole('link', { name: /전 계정 열기/u })
        .map((link) => link.getAttribute('href')),
    ).toEqual(
      earlierAccounts.accounts.map(({ userId }) => `/users/${userId}?purpose=REPORT_REVIEW`),
    );
  });

  it('make no card when there is none', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(noEarlierAccounts));
    const { container } = show();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    // The answer is drawn by now.
    await new Promise((resolve) => setTimeout(resolve));
    expect(container).toBeEmptyDOMElement();
  });

  it('say that the read failed, because the operator would take no card for no record', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: 'upstream_unavailable' } }, { status: 502 }),
    );
    show();
    const card = await screen.findByRole('region', CARD);
    expect(within(card).getByRole('alert')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledOnce();

    fetchMock.mockResolvedValueOnce(Response.json(earlierAccounts));
    await userEvent.click(within(card).getByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findAllByRole('table')).toHaveLength(2);
  });

  it('say that they are being read, the first time and again after a failure', async () => {
    const failed = () =>
      Response.json({ error: { code: 'upstream_unavailable' } }, { status: 502 });
    let answer = (_: Response) => {};
    const held = () => new Promise<Response>((resolve) => (answer = resolve));
    fetchMock.mockImplementationOnce(held);
    show();
    expect(screen.getByRole('status')).toHaveTextContent('불러오는 중');
    expect(screen.queryByRole('region', CARD)).toBeNull();
    await act(async () => answer(failed()));

    const card = screen.getByRole('region', CARD);
    const again = within(card).getByRole('button', { name: '다시 불러오기' });
    fetchMock.mockImplementationOnce(held);
    await userEvent.click(again);
    expect(within(card).getByRole('status')).toHaveTextContent('불러오는 중');
    expect(within(card).queryByRole('alert')).toBeNull();
    expect(again).toBeDisabled();
    await act(async () => answer(failed()));
    expect(within(card).getByRole('alert')).toBeVisible();
    expect(again).toHaveFocus();
  });
});
