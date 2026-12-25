import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { handledReports, openReports, RENDERED_AT } from '@/ui/__stories__/report-fixtures';
import { ReportsScreen } from './ReportsScreen';

// The report list: what a row shows without opening it, which would be recorded, and the filters as links.

type Props = Parameters<typeof ReportsScreen>[0];
const show = (props: Partial<Props> = {}) =>
  render(
    <ReportsScreen
      reports={openReports}
      address={{}}
      nextCursor={null}
      renderedAt={RENDERED_AT}
      {...props}
    />,
  );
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

describe('ReportsScreen', () => {
  it('shows the risk, the target and the wait of an open report, and neither member', () => {
    show();
    expect(cells(0)).toEqual([
      '5b70e1a2',
      '고위험',
      '대화 메시지',
      '협박·위협',
      '검토 전',
      '6시간 50분',
      '2026-12-23 05:10',
    ]);
    expect(screen.getByRole('link', { name: '5b70e1a2' })).toHaveAttribute(
      'href',
      `/reports/${openReports[0]!.id}`,
    );
  });

  it('shows the result and no wait once handled', () => {
    show({ reports: handledReports, address: { status: 'RESOLVED' } });
    expect(cells(0).slice(4, 6)).toEqual(['처리 완료위반을 확인하고 조치', '—']);
  });

  it('keeps the other filter in each link and both in the next page', () => {
    show({ address: { status: 'IN_REVIEW', riskTier: 'HIGH' }, nextCursor: 'next' });
    expect(links('신고 상태')).toEqual([
      ['열린 신고(위험 높은 순)', '/reports?riskTier=HIGH', null],
      ['검토 전', '/reports?status=SUBMITTED&riskTier=HIGH', null],
      ['검토 중', '/reports?status=IN_REVIEW&riskTier=HIGH', 'page'],
      ['처리 완료', '/reports?status=RESOLVED&riskTier=HIGH', null],
    ]);
    expect(links('위험 등급')[0]).toEqual(['모든 등급', '/reports?status=IN_REVIEW', null]);
    expect(screen.getByRole('link', { name: '다음 신고 보기' })).toHaveAttribute(
      'href',
      '/reports?status=IN_REVIEW&riskTier=HIGH&cursor=next',
    );
  });

  it('reads an empty queue apart from an empty filter', () => {
    show({ reports: [] }).unmount();
    show({ reports: [], address: { riskTier: 'HIGH' } });
    expect(screen.getByText('조건에 맞는 신고가 없습니다.')).toBeVisible();
    expect(screen.queryByText('열린 신고가 없습니다.')).toBeNull();
  });
});
