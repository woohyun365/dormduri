import type { EnforcementNotice, ReportListItem } from '@repo/safety-contract';
import { describe, expect, it } from 'vitest';
import {
  nextToRead,
  OUTSIDE_SEASON,
  toRecordRows,
  toSeasonLines,
  type SeasonPages,
} from './seasonRecords';

const now = new Date('2026-12-23T03:00:00.000Z');
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T03:00:00.000Z`;
const report = (id: string, day: number): ReportListItem => ({
  id,
  targetType: 'PROFILE',
  targetNickname: '푸른고래',
  targetWithdrawn: false,
  reason: 'OTHER',
  receivedAt: at(day),
  status: 'RESOLVED',
  reviewStartedAt: null,
  closedAt: null,
  outcome: null,
});
const measure = (id: string, day: number): EnforcementNotice => ({
  id,
  actionType: 'WARNING',
  reasonCategory: 'OTHER',
  status: 'ENDED',
  seasonLabel: null,
  scope: 'RECORD_ONLY',
  policyBasis: 'SERVICE_RULE_VIOLATION',
  effectiveFrom: at(1),
  effectiveUntil: null,
  createdAt: at(day),
});
const pages = (
  reports: ReportListItem[],
  measures: EnforcementNotice[],
  next: { reports?: string; measures?: string } = {},
): SeasonPages => ({
  reports: {
    items: reports,
    pageInfo: { hasNextPage: Boolean(next.reports), nextCursor: next.reports ?? null },
  },
  measures: {
    items: measures,
    pageInfo: { hasNextPage: Boolean(next.measures), nextCursor: next.measures ?? null },
  },
});
const shown = (read: SeasonPages, count = 20) => {
  const { rows, hasMore } = toRecordRows(read, count, now);
  return { ids: rows.map(({ row }) => row.id), hasMore };
};

describe('the lines of the ended records', () => {
  it('keeps the order of the seasons, then the records of none, and leaves out what holds nothing', () => {
    const season = (seasonId: string, reportCount: number, enforcementCount: number) => ({
      seasonId,
      seasonLabel: `${seasonId} 시즌`,
      reportCount,
      enforcementCount,
    });
    const lines = toSeasonLines({
      seasons: [season('s3', 0, 1), season('s2', 0, 0), season('s1', 2, 0)],
      outsideSeason: { reportCount: 1, enforcementCount: 0 },
    });
    expect(lines.map(({ key, label }) => [key, label])).toEqual([
      ['s3', 's3 시즌'],
      ['s1', 's1 시즌'],
      [OUTSIDE_SEASON, null],
    ]);
    expect(
      toSeasonLines({ seasons: [], outsideSeason: { reportCount: 0, enforcementCount: 0 } }),
    ).toEqual([]);
  });
});

describe('the two lists of a season in one order', () => {
  it('puts the newest first, and the report first of one moment', () => {
    const read = pages([report('r9', 9), report('r5', 5)], [measure('e9', 9), measure('e7', 7)]);
    expect(shown(read)).toEqual({ ids: ['r9', 'e9', 'e7', 'r5'], hasMore: false });
    expect(nextToRead(read, 20)).toBeNull();
  });

  it('holds back the rows a page not read yet could go above', () => {
    const read = pages([report('r9', 9), report('r5', 5)], [measure('e7', 7), measure('e3', 3)], {
      reports: 'c1',
    });
    expect(shown(read)).toEqual({ ids: ['r9', 'e7', 'r5'], hasMore: true });
    expect(nextToRead(read, 3)).toBeNull();
    expect(nextToRead(read, 4)).toBe('reports');

    const joined = pages(
      [report('r9', 9), report('r5', 5), report('r4', 4)],
      [measure('e7', 7), measure('e3', 3)],
    );
    expect(shown(joined)).toEqual({ ids: ['r9', 'e7', 'r5', 'r4', 'e3'], hasMore: false });
  });

  it('holds back a measure of the moment the reports stopped at, and not a report', () => {
    expect(shown(pages([report('r5', 5)], [measure('e5', 5)], { reports: 'c1' })).ids).toEqual([
      'r5',
    ]);
    expect(shown(pages([report('r5', 5)], [measure('e5', 5)], { measures: 'c1' })).ids).toEqual([
      'r5',
      'e5',
    ]);
  });

  it('reads the list that stopped at the newer row first when both go on', () => {
    const next = { reports: 'c1', measures: 'c2' };
    expect(nextToRead(pages([report('r5', 5)], [measure('e7', 7)], next), 20)).toBe('measures');
    expect(nextToRead(pages([report('r8', 8)], [measure('e7', 7)], next), 20)).toBe('reports');
  });

  it('shows only as many as asked and says more are there', () => {
    const read = pages([report('r9', 9), report('r5', 5)], []);
    expect(shown(read, 1)).toEqual({ ids: ['r9'], hasMore: true });
  });
});
