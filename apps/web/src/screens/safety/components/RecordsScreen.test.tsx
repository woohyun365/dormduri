import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { everyRecord, type RecordFilter } from '../model/recordFilter';
import type {
  MeasureRow,
  MoreRead,
  RecordEntry,
  ReportRow,
  SafetyRecords,
} from '../model/safetyRows';
import { RecordsScreen } from './RecordsScreen';

const report = (id: string, stage: ReportRow['stage'] = 'RESOLVED'): RecordEntry => ({
  kind: 'report',
  row: {
    id,
    targetType: 'CHAT_MESSAGE',
    targetNickname: `회원 ${id}`,
    targetWithdrawn: false,
    reason: 'FALSE_PROFILE',
    receivedAt: '12월 9일',
    stage,
  },
});
const measure = (id: string, patch: Partial<MeasureRow> = {}): RecordEntry => ({
  kind: 'measure',
  row: {
    id,
    action: 'WARNING',
    reason: 'OTHER',
    start: '12월 1일',
    end: null,
    active: false,
    closure: null,
    ...patch,
  },
});

const ready = (value: Partial<SafetyRecords>) =>
  ({
    status: 'ready',
    value: {
      filter: everyRecord,
      years: [2026],
      open: [],
      ended: { rows: [], hasMore: false },
      ...value,
    },
  }) as const;
const ended = (...rows: RecordEntry[]) => ({ rows, hasMore: false });
const addresses = (list: HTMLElement) =>
  within(list)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));

// What is still going on stands over what has ended, a group with no rows has no name, and the tab and the year of the
// address are for both (Owner 2027-01-01). Every row opens its own page (Owner OUX-Q25~Q27).
describe('RecordsScreen', () => {
  it('puts what is still going on over what has ended, each in the order it was given', () => {
    render(
      <RecordsScreen
        records={ready({
          open: [measure('e5', { active: true }), report('r5', 'RECEIVED')],
          ended: ended(report('r3'), measure('e2'), report('r1')),
        })}
        unreadCount={0}
      />,
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent)).toEqual([
      '진행 중',
      '완료',
    ]);
    expect(addresses(screen.getByRole('list', { name: '진행 중' }))).toEqual([
      '/account/records/measures/e5',
      '/account/records/reports/r5',
    ]);
    expect(addresses(screen.getByRole('list', { name: '완료' }))).toEqual([
      '/account/records/reports/r3',
      '/account/records/measures/e2',
      '/account/records/reports/r1',
    ]);
    expect(screen.getByRole('link', { name: /회원 r3님 대화 메시지 신고/ })).toBeVisible();
  });

  it.each([
    ['진행 중', { open: [report('r5', 'RECEIVED')] }],
    ['완료', { ended: ended(report('r3')) }],
  ])('names only %s when the other group has no rows', (name, value) => {
    render(<RecordsScreen records={ready(value)} unreadCount={0} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent)).toEqual([
      name,
    ]);
  });

  it('keeps the year in the address of every tab, and both in the address of every row', () => {
    const filter: RecordFilter = { kind: 'reports', year: 2026 };
    render(
      <RecordsScreen
        records={ready({ filter, ended: ended(report('r3')) })}
        filter={filter}
        unreadCount={0}
      />,
    );
    const tabs = screen.getByRole('navigation', { name: '기록 종류' });
    expect(addresses(tabs)).toEqual([
      '/account/records?year=2026',
      '/account/records?kind=reports&year=2026',
      '/account/records?kind=measures&year=2026',
    ]);
    expect(within(tabs).getByRole('link', { current: 'page' })).toHaveTextContent('신고');
    expect(addresses(screen.getByRole('list', { name: '완료' }))).toEqual([
      '/account/records/reports/r3?kind=reports&year=2026',
    ]);
  });

  it('keeps an open record open under another tab', () => {
    render(
      <RecordsScreen
        records={ready({ ended: ended(report('r3')) })}
        openPath="/account/records/reports/r3"
        unreadCount={0}
      />,
    );
    expect(addresses(screen.getByRole('navigation', { name: '기록 종류' }))).toEqual([
      '/account/records/reports/r3',
      '/account/records/reports/r3?kind=reports',
      '/account/records/reports/r3?kind=measures',
    ]);
    expect(screen.getByRole('link', { name: /회원 r3님/ })).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['reports', '신고 기록이 없어요'],
    ['measures', '제재 기록이 없어요'],
  ] as const)(
    'says in one line that a tab has no record (%s), and keeps the tabs',
    (kind, line) => {
      const filter = { kind, year: null };
      render(<RecordsScreen records={ready({ filter })} filter={filter} unreadCount={0} />);
      expect(screen.getByText(line)).toBeVisible();
      expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
      expect(screen.getByRole('navigation', { name: '기록 종류' })).toBeVisible();
    },
  );

  it('has no tabs for a member without any record', () => {
    render(<RecordsScreen records={ready({ years: [] })} unreadCount={0} />);
    expect(screen.getByText('아직 기록이 없어요')).toBeVisible();
    expect(screen.queryByRole('navigation', { name: '기록 종류' })).toBeNull();
  });

  it('offers the years that hold a record, latest first, and tells the one pressed', () => {
    const onPickYear = vi.fn();
    const show = (year: number | null) => {
      const filter = { ...everyRecord, year };
      return (
        <RecordsScreen
          records={ready({ filter, years: [2027, 2025], ended: ended(report('r3')) })}
          filter={filter}
          unreadCount={0}
          onPickYear={onPickYear}
        />
      );
    };
    const { rerender } = render(show(null));
    const years = () => screen.getByRole('combobox', { name: '기간' });
    expect(years()).toHaveTextContent('전체 기간');
    fireEvent.click(years());
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '전체 기간',
      '2027년',
      '2025년',
    ]);
    fireEvent.click(screen.getByRole('option', { name: '2025년' }));
    expect(onPickYear).toHaveBeenLastCalledWith(2025);

    rerender(show(2025));
    expect(years()).toHaveTextContent('2025년');
    fireEvent.click(years());
    fireEvent.click(screen.getByRole('option', { name: '전체 기간' }));
    expect(onPickYear).toHaveBeenLastCalledWith(null);
  });

  it('has no years to choose while every record is of one', () => {
    render(<RecordsScreen records={ready({ ended: ended(report('r3')) })} unreadCount={0} />);
    expect(screen.queryByRole('combobox', { name: '기간' })).toBeNull();
  });

  it('keeps the tabs over a tab that could not be read, and the way to read it again', () => {
    const onRetry = vi.fn();
    render(
      <RecordsScreen
        records={{ status: 'unavailable' }}
        filter={{ kind: 'reports', year: null }}
        unreadCount={0}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('navigation', { name: '기록 종류' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('asks for the next ended records once while they come, and again after they failed', () => {
    const onMore = vi.fn();
    const show = (more: MoreRead) => (
      <RecordsScreen
        records={ready({ ended: { rows: [report('r3')], hasMore: true } })}
        unreadCount={0}
        more={more}
        onMore={onMore}
      />
    );
    const { rerender } = render(show('idle'));
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(onMore).toHaveBeenCalledTimes(1);

    rerender(show('pending'));
    fireEvent.click(screen.getByRole('button', { name: '불러오는 중' }));
    expect(onMore).toHaveBeenCalledTimes(1);

    rerender(show('failed'));
    expect(screen.getByRole('alert')).toHaveTextContent('다음 기록을 불러오지 못했어요');
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(onMore).toHaveBeenCalledTimes(2);
  });
});
