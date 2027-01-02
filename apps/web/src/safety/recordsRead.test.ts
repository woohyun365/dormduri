import type { EnforcementNotice, ReportListItem } from '@repo/safety-contract';
import { describe, expect, it } from 'vitest';
import { everyRecord } from '@/screens/safety';
import { joinRecords, toSafetyRecords, withMoreEnded, type RecordsRead } from './recordsRead';

const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T03:00:00.000Z`;
const report = (id: string, day: number, status: ReportListItem['status'] = 'RESOLVED') =>
  ({
    id,
    targetType: 'PROFILE',
    targetNickname: '푸른고래',
    targetWithdrawn: false,
    reason: 'OTHER',
    receivedAt: at(day),
    status,
    reviewStartedAt: null,
    closedAt: null,
    outcome: null,
  }) satisfies ReportListItem;
const measure = (id: string, day: number, status: EnforcementNotice['status']) =>
  ({
    id,
    actionType: 'WARNING',
    reasonCategory: 'OTHER',
    status,
    seasonLabel: null,
    scope: 'RECORD_ONLY',
    policyBasis: 'SERVICE_RULE_VIOLATION',
    effectiveFrom: at(day),
    effectiveUntil: null,
    createdAt: at(day),
  }) satisfies EnforcementNotice;
const pageInfo = { hasNextPage: false, nextCursor: null };
const ended = (reports: ReportListItem[], measures: EnforcementNotice[] = []) => ({
  reports: { items: reports, pageInfo },
  measures: { items: measures, pageInfo },
});
const read = (patch: Partial<RecordsRead>): RecordsRead => ({
  filter: everyRecord,
  years: [2026],
  measures: [],
  reports: [],
  ended: ended([]),
  shown: 20,
  ...patch,
});
const ids = (given: RecordsRead) => {
  const records = toSafetyRecords(given, new Date(at(20)));
  const of = (rows: typeof records.open) => rows.map(({ row }) => row.id);
  return { open: of(records.open), ended: of(records.ended.rows) };
};

describe('the records as they were read', () => {
  it('puts the measures in force before the reports not resolved yet', () => {
    const given = read({
      measures: [measure('e1', 1, 'ACTIVE')],
      reports: [report('r9', 9, 'RECEIVED')],
    });
    expect(ids(given).open).toEqual(['e1', 'r9']);
  });

  it('shows one that ended between the two reads once, as ended', () => {
    const given = read({
      measures: [measure('e1', 1, 'ACTIVE')],
      reports: [report('r2', 2, 'IN_REVIEW'), report('r1', 1, 'RECEIVED')],
      ended: ended([report('r2', 2)], [measure('e1', 1, 'ENDED')]),
    });
    expect(ids(given)).toEqual({ open: ['r1'], ended: ['r2', 'e1'] });
  });

  it('lists a record once when the next ones were read from a list that moved meanwhile', () => {
    const now = read({ ended: ended([report('r4', 4), report('r3', 3)]) });
    const on = ended([report('r3', 3), report('r2', 2)]);
    const more = withMoreEnded(now, on, 40);
    expect(ids(more).ended).toEqual(['r4', 'r3', 'r2']);
    expect(more.shown).toBe(40);
  });

  it('keeps the ended ones shown when a read of fewer is answered after them, with what goes on of now', () => {
    const shown = read({ ended: ended([report('r2', 2), report('r1', 1)]), shown: 40 });
    const now = read({ reports: [report('r5', 5, 'RECEIVED')], ended: ended([report('r2', 2)]) });
    expect(ids(joinRecords(shown, now))).toEqual({ open: ['r5'], ended: ['r2', 'r1'] });
    const further = read({ ended: ended([report('r3', 3)]), shown: 40 });
    expect(ids(joinRecords(shown, further)).ended).toEqual(['r3']);
  });
});
