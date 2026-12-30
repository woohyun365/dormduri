import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  EndedRecord,
  MoreRead,
  ReportRow,
  SafetyRecords,
  SeasonRecords,
} from '../model/safetyRows';
import { RecordsScreen } from './RecordsScreen';

const report = (id: string, stage: ReportRow['stage']): ReportRow => ({
  id,
  targetType: 'PROFILE',
  targetNickname: `회원 ${id}`,
  targetWithdrawn: false,
  reason: 'FALSE_PROFILE',
  receivedAt: '12월 9일',
  stage,
});

const ended = (id: string): EndedRecord => ({ kind: 'report', row: report(id, 'RESOLVED') });

const season = (key: string, patch: Partial<SeasonRecords> = {}): SeasonRecords => ({
  key,
  label: `${key} 시즌`,
  reportCount: 1,
  measureCount: 0,
  records: null,
  ...patch,
});

const ready = (value: SafetyRecords) => ({ status: 'ready', value }) as const;

// What is still going on stands on top and the ended records fold by season; a season's list is
// read when its line opens, and every row opens its own page (Owner OUX-Q25~Q27).
describe('RecordsScreen', () => {
  it('puts the open reports on top and folds every season', () => {
    render(
      <RecordsScreen
        records={ready({
          activeMeasures: [],
          openReports: [report('r5', 'RECEIVED')],
          seasons: [
            season('now', {
              records: {
                status: 'ready',
                value: { rows: [ended('r3')], hasMore: false, more: 'idle' },
              },
            }),
            season('before'),
          ],
        })}
        unreadCount={0}
        palette="dark"
      />,
    );

    expect(screen.getByRole('link', { name: /회원 r5님 프로필/ })).toHaveAttribute(
      'href',
      '/account/records/reports/r5',
    );
    const now = screen.getByRole('button', { name: /now 시즌/ });
    const before = screen.getByRole('button', { name: /before 시즌/ });
    expect(now).toHaveAttribute('aria-expanded', 'false');
    expect(before).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /회원 r3님/ })).toBeNull();

    fireEvent.click(now);
    expect(now).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /회원 r3님 프로필/ })).toBeVisible();
    expect(before).toHaveAttribute('aria-expanded', 'false');
  });

  it('reads a folded season once when its line opens, and again from a failed read', () => {
    const onOpenSeason = vi.fn();
    const { rerender } = render(
      <RecordsScreen
        records={ready({ activeMeasures: [], openReports: [], seasons: [season('before')] })}
        unreadCount={0}
        onOpenSeason={onOpenSeason}
        palette="dark"
      />,
    );

    const line = screen.getByRole('button', { name: /before 시즌/ });
    fireEvent.click(line);
    fireEvent.click(line);
    expect(onOpenSeason).toHaveBeenCalledTimes(1);
    expect(onOpenSeason).toHaveBeenCalledWith('before');

    rerender(
      <RecordsScreen
        records={ready({
          activeMeasures: [],
          openReports: [],
          seasons: [season('before', { records: { status: 'unavailable' } })],
        })}
        unreadCount={0}
        onOpenSeason={onOpenSeason}
        palette="dark"
      />,
    );
    fireEvent.click(line);
    const region = document.getElementById(line.getAttribute('aria-controls') ?? '');
    fireEvent.click(within(region!).getByRole('button', { name: '다시 불러오기' }));
    expect(onOpenSeason).toHaveBeenCalledTimes(2);
  });

  it("asks for a season's next page once while it comes, and again after it failed", () => {
    const onMoreSeason = vi.fn();
    const show = (more: MoreRead) => (
      <RecordsScreen
        records={ready({
          activeMeasures: [],
          openReports: [],
          seasons: [
            season('now', {
              records: { status: 'ready', value: { rows: [ended('r3')], hasMore: true, more } },
            }),
          ],
        })}
        unreadCount={0}
        onMoreSeason={onMoreSeason}
      />
    );
    const { rerender } = render(show('idle'));
    fireEvent.click(screen.getByRole('button', { name: /now 시즌/ }));

    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(onMoreSeason).toHaveBeenCalledWith('now');

    rerender(show('pending'));
    fireEvent.click(screen.getByRole('button', { name: '불러오는 중' }));
    expect(onMoreSeason).toHaveBeenCalledTimes(1);

    rerender(show('failed'));
    expect(screen.getByRole('alert')).toHaveTextContent('다음 기록을 불러오지 못했어요');
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(onMoreSeason).toHaveBeenCalledTimes(2);
  });

  it('says nothing is going on when only ended records are left', () => {
    render(
      <RecordsScreen
        records={ready({ activeMeasures: [], openReports: [], seasons: [season('before')] })}
        unreadCount={0}
      />,
    );
    expect(screen.getByText('진행 중인 조치나 처리 중인 신고가 없어요.')).toBeVisible();
  });
});
