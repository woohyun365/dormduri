import type { GlobalNoticePreview } from '@repo/shared/notices';
import { describe, expect, it } from 'vitest';
import { toNoticeDetail, toNoticePage, toNoticeRow } from './noticeAnswers';
import { bandNotices, byMonth, readSeverity, windowNotices, type NoticeRow } from './noticeRows';

const now = new Date('2026-12-14T03:00:00.000Z');
const answer = (over: Partial<GlobalNoticePreview> = {}): GlobalNoticePreview => ({
  id: 'n1',
  title: '새벽 점검',
  summary: '로그인을 쓸 수 없어요.',
  severity: 'MAINTENANCE',
  publishedAt: '2026-12-14T01:00:00.000Z',
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
  createdAt: '2026-12-13T01:00:00.000Z',
  updatedAt: '2026-12-14T01:00:00.500Z',
  ...over,
});
const row = (id: string, severity: NoticeRow['severity']): NoticeRow =>
  toNoticeRow(answer({ id, severity }), now);
const ids = (rows: readonly NoticeRow[]) => rows.map(({ id }) => id);

describe('where a notice shows', () => {
  const rows = [
    row('warning', 'WARNING'),
    row('newer', 'CRITICAL'),
    row('info', 'INFO'),
    row('maintenance', 'MAINTENANCE'),
    row('older', 'CRITICAL'),
  ];

  it('puts the most pressing first in the band, the newest first within a kind, and no plain one', () => {
    expect(ids(bandNotices(rows))).toEqual(['newer', 'older', 'maintenance', 'warning']);
  });

  it('opens the window with the critical ones that were not set aside', () => {
    expect(ids(windowNotices(rows))).toEqual(['newer', 'older']);
    expect(ids(windowNotices(rows, new Set(['newer'])))).toEqual(['older']);
  });
});

describe('the kind in the address', () => {
  it('takes a kind of the contract and reads anything else as every kind', () => {
    expect(readSeverity('CRITICAL')).toBe('CRITICAL');
    expect(readSeverity('critical')).toBeNull();
    expect(readSeverity(['INFO', 'WARNING'])).toBeNull();
    expect(readSeverity(undefined)).toBeNull();
  });
});

describe('the answers as rows', () => {
  it('says the days and the maintenance in Korean time', () => {
    expect(
      toNoticeRow(
        answer({
          expiresAt: '2026-12-19T19:00:00.000Z',
          maintenanceStartsAt: '2026-12-19T17:00:00.000Z',
          maintenanceEndsAt: '2026-12-19T19:00:00.000Z',
        }),
        now,
      ),
    ).toEqual({
      id: 'n1',
      title: '새벽 점검',
      summary: '로그인을 쓸 수 없어요.',
      severity: 'MAINTENANCE',
      publishedAt: '12월 14일',
      maintenance: '12월 20일 오전 2:00~4:00',
    });
  });

  it('puts the year in front once the maintenance is not of this year', () => {
    const { maintenance } = toNoticeRow(
      answer({
        maintenanceStartsAt: '2026-12-31T14:00:00.000Z',
        maintenanceEndsAt: '2026-12-31T17:00:00.000Z',
      }),
      now,
    );
    expect(maintenance).toMatch(/2026년 12월 31일.*2027년 1월 1일/);
  });

  it('says a change only when the notice was changed after it was published', () => {
    const detail = (updatedAt: string) =>
      toNoticeDetail({ ...answer({ updatedAt }), body: '본문' }, now).updatedAt;
    expect(detail('2026-12-14T01:00:00.500Z')).toBeNull();
    expect(detail('2026-12-13T01:00:00.000Z')).toBeNull();
    expect(detail('2026-12-14T02:30:00.000Z')).toBe('12월 14일 오전 11:30');
  });

  it('puts the listed notices under the month of the Korean day, with its year', () => {
    const items = [
      answer({ id: 'a', publishedAt: '2026-12-31T15:30:00.000Z' }),
      answer({ id: 'b', publishedAt: '2026-12-31T14:30:00.000Z' }),
      answer({ id: 'c', publishedAt: '2026-12-01T01:00:00.000Z' }),
    ];
    const { rows } = toNoticePage(
      { items, pageInfo: { hasNextPage: false, nextCursor: null } },
      now,
    );
    expect(byMonth(rows).map((month) => [month.month, ids(month.rows)])).toEqual([
      ['2027년 1월', ['a']],
      ['2026년 12월', ['b', 'c']],
    ]);
  });

  it('has more while the answer gives a cursor', () => {
    const page = (nextCursor: string | null) =>
      toNoticePage(
        { items: [answer()], pageInfo: { hasNextPage: nextCursor !== null, nextCursor } },
        now,
      );
    expect(page('c1').hasMore).toBe(true);
    expect(page(null)).toMatchObject({ hasMore: false, rows: [{ id: 'n1' }] });
  });
});
