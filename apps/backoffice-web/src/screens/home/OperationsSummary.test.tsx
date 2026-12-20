import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatThreshold, formatWait } from '@/ui/format';
import {
  operationsOverviewExceeded,
  operationsOverviewQuiet,
  operationsReaderSession,
} from '@/ui/__stories__/fixtures';
import { HomeDashboard } from './HomeDashboard';

// The home's 운영 현황 card (design guide ④ dashboard): the home page reads the operations summary only for a session
// with `admin:operations:read`; this screen draws what it got, past-threshold items first.

function home(operations?: Parameters<typeof HomeDashboard>[0]['operations']) {
  return render(
    <HomeDashboard
      session={operationsReaderSession}
      pending={null}
      legalPending={null}
      operations={operations}
    />,
  );
}

function card() {
  return screen.getByRole('region', { name: '운영 현황' });
}

describe('HomeDashboard operations summary', () => {
  it('draws no operations card without the summary', () => {
    const view = home();
    expect(screen.queryByRole('region', { name: '운영 현황' })).toBeNull();
    view.rerender(
      <HomeDashboard
        session={operationsReaderSession}
        pending={null}
        legalPending={null}
        operations={null}
      />,
    );
    expect(screen.queryByRole('region', { name: '운영 현황' })).toBeNull();
    expect(screen.getByRole('region', { name: '처리할 일' })).toBeInTheDocument();
  });

  it('lists what is past its threshold, the high-risk reports first, with the thresholds in words', () => {
    home(operationsOverviewExceeded);
    const items = within(card())
      .getByRole('list', { name: '기준을 넘은 항목' })
      .querySelectorAll('li');
    expect([...items].map((item) => item.textContent)).toEqual([
      '초과검토하지 않은 고위험 신고가 있습니다.',
      '초과검토를 4시간 넘게 기다린 고위험 신고가 있습니다.',
      '초과검토를 24시간 넘게 기다린 신고가 있습니다.',
      '초과답을 24시간 넘게 기다린 문의가 있습니다.',
    ]);
  });

  it('shows the waiting counts and oldest waits for tickets and each risk tier', () => {
    home(operationsOverviewExceeded);
    const rows = within(card()).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      '답을 기다리는 문의3건1일 2시간',
      '검토를 기다리는 고위험 신고1건5시간',
      '검토를 기다리는 중위험 신고0건—',
      '검토를 기다리는 저위험 신고2건1일 1시간',
    ]);
    expect(card()).toHaveTextContent('2026-11-24 09:58 KST 기준');
  });

  it('says nothing is past its threshold when the API lists none', () => {
    home(operationsOverviewQuiet);
    expect(card()).toHaveTextContent('기준을 넘은 항목이 없습니다.');
    expect(within(card()).queryByRole('list', { name: '기준을 넘은 항목' })).toBeNull();
    expect(within(card()).getByRole('row', { name: /저위험/u })).toHaveTextContent('1분 미만');
  });

  it('says the summary could not be read and keeps the rest of the home', () => {
    home('unavailable');
    expect(within(card()).getByRole('status')).toHaveTextContent(
      '운영 현황을 지금 읽지 못했습니다.',
    );
    expect(within(card()).queryByRole('table')).toBeNull();
    expect(screen.getByRole('region', { name: '내 접속' })).toBeInTheDocument();
  });

  it('writes a wait in its two largest units, rounded down', () => {
    expect([null, 0, 59, 60, 3_599, 3_600, 5_400, 86_399, 86_400, 90_000].map(formatWait)).toEqual([
      '—',
      '1분 미만',
      '1분 미만',
      '1분',
      '59분',
      '1시간',
      '1시간 30분',
      '23시간 59분',
      '1일',
      '1일 1시간',
    ]);
    expect([86_400, 14_400, 5_400].map(formatThreshold)).toEqual(['24시간', '4시간', '1시간 30분']);
  });
});
