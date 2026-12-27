import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  privacyTickets,
  resolvedTickets,
  TICKETS_DRAWN_AT,
  waitingTickets,
} from '../../ui/__stories__/support-fixtures';
import { noteTicketChange, takeListIsOld } from './ticket-changes';
import { TicketsScreen } from './TicketsScreen';

// The inquiry list (backoffice-web README §10): what a row shows without opening it, and the filters as links.

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  router.refresh.mockReset();
  takeListIsOld();
});

type Props = Parameters<typeof TicketsScreen>[0];

function show(props: Partial<Props> = {}) {
  return render(
    <TicketsScreen
      tickets={waitingTickets}
      address={{}}
      nextCursor={null}
      renderedAt={TICKETS_DRAWN_AT}
      {...props}
    />,
  );
}

const cells = (index: number) =>
  within(screen.getAllByRole('row')[index + 1]!)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
const links = (name: string) =>
  within(screen.getByRole('navigation', { name }))
    .getAllByRole('link')
    .map((link) => [
      link.textContent,
      link.getAttribute('href'),
      link.getAttribute('aria-current'),
    ]);

it('says when it was read, and reads itself again when the operator asks', async () => {
  show();
  expect(screen.getByText(/기준$/u)).toHaveTextContent(
    `이 목록 ${waitingTickets.length}건 · 10:00 기준`,
  );
  await userEvent.click(screen.getByRole('button', { name: '새로고침' }));
  expect(router.refresh).toHaveBeenCalledTimes(1);
});

describe('a row', () => {
  it('says how long an inquiry waits, and its deadline when it is a privacy request', () => {
    show();
    expect(cells(0)).toEqual([
      '5a1b7c20',
      '매칭',
      '새 문의',
      '1일 3시간',
      '2026-11-30 06:30',
      '2026-11-30 06:30',
      '—',
    ]);
    expect(cells(1).slice(1, 3)).toEqual(['이의 신청신고 처리 결과', '답변 필요']);
    expect(cells(2)[6]).toBe('2026-12-11 23:59');
    expect(cells(3)[3]).toBe('1분 미만');
    expect(screen.getByRole('link', { name: '5a1b7c20' })).toHaveAttribute(
      'href',
      `/support/${waitingTickets[0]!.id}`,
    );
  });

  it('shows no wait while the member is asked, and marks a passed deadline of an open request', () => {
    show({ tickets: privacyTickets, address: { category: 'PRIVACY_REQUEST' } });
    expect(cells(0)[6]).toBe('2026-11-29 23:59기한 지남');
    expect(cells(1).slice(2, 4)).toEqual(['회원 답 기다림', '—']);
    expect(cells(1)[6]).toBe('2026-12-04 23:59');
  });

  it('shows neither a wait nor a passed deadline once handled', () => {
    show({
      tickets: [{ ...privacyTickets[0]!, status: 'CLOSED' }, ...resolvedTickets],
      address: { status: 'CLOSED' },
    });
    expect(cells(0).slice(2, 4)).toEqual(['닫힘', '—']);
    expect(screen.queryByText('기한 지남')).toBeNull();
  });
});

describe('the filters', () => {
  it('starts with the inquiries to answer and keeps the category when the status changes', () => {
    show({ address: { category: 'BUG' } });
    expect(links('문의 상태')).toEqual([
      ['답할 문의', '/support?category=BUG', 'page'],
      ['회원 답 기다림', '/support?status=WAITING_USER&category=BUG', null],
      ['해결', '/support?status=RESOLVED&category=BUG', null],
      ['닫힘', '/support?status=CLOSED&category=BUG', null],
    ]);
  });

  it('shows the open privacy requests in one list, by deadline', () => {
    show({ address: { category: 'PRIVACY_REQUEST' } });
    expect(links('문의 상태').map(([label]) => label)).toEqual([
      '열린 요청(기한순)',
      '해결',
      '닫힘',
    ]);
  });

  it('leaves the member wait when privacy requests are chosen', () => {
    show({ address: { status: 'WAITING_USER' } });
    const byLabel = new Map(links('문의 분류').map(([label, href]) => [label, href]));
    expect(byLabel.get('개인정보 요청')).toBe('/support?category=PRIVACY_REQUEST');
    expect(byLabel.get('계정')).toBe('/support?status=WAITING_USER&category=ACCOUNT');
  });

  it('carries the filters to the next page', () => {
    show({ address: { status: 'CLOSED', category: 'BUG' }, nextCursor: 'next' });
    expect(screen.getByRole('link', { name: '다음 문의 보기' })).toHaveAttribute(
      'href',
      '/support?status=CLOSED&category=BUG&cursor=next',
    );
  });
});

describe('an empty list', () => {
  it('reads apart from an empty filter', () => {
    const { unmount } = show({ tickets: [] });
    expect(screen.getByText('답할 문의가 없습니다.')).toBeVisible();
    unmount();
    show({ tickets: [], address: { status: 'CLOSED' } });
    expect(screen.getByText('이 조건의 문의가 없습니다.')).toBeVisible();
    expect(screen.getByRole('link', { name: '답할 문의 보기' })).toHaveAttribute(
      'href',
      '/support',
    );
  });
});

describe('a list the browser kept', () => {
  it('is read again once after an inquiry was handled in this tab', () => {
    show().unmount();
    expect(router.refresh).not.toHaveBeenCalled();
    noteTicketChange(waitingTickets[0]!.id, '2026-12-01T01:00:10.000Z');
    show().unmount();
    show();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
