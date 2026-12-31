import type { EnforcementNotice, EnforcementNoticeDetail } from '@repo/safety-contract';
import { describe, expect, it } from 'vitest';
import { leadingRestriction, toRestriction, toRestrictionSummary } from './restriction';

const now = new Date('2026-12-23T03:00:00.000Z');
const until = '2027-01-15T06:00:00.000Z';
const measure = (patch: Partial<EnforcementNotice> = {}): EnforcementNotice => ({
  id: 'sanction.e1',
  actionType: 'SUSPENSION',
  reasonCategory: 'SEXUAL_HARASSMENT',
  status: 'ACTIVE',
  seasonLabel: null,
  scope: 'SERVICE',
  policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
  effectiveFrom: '2026-12-16T06:00:00.000Z',
  effectiveUntil: until,
  createdAt: '2026-12-16T06:00:00.000Z',
  ...patch,
});
const detail = (appeal: EnforcementNoticeDetail['appeal'] = null): EnforcementNoticeDetail => ({
  ...measure(),
  appeal,
});

describe("the restriction's page model", () => {
  it.each([
    [
      'an end in Korean time with its year',
      { status: 'SUSPENDED', suspendedUntil: until },
      { kind: 'SUSPENSION', end: '2027년 1월 15일 오후 3:00' },
    ],
    [
      'an end after midnight in Korea on the next Korean day',
      { status: 'SUSPENDED', suspendedUntil: '2027-01-14T15:30:00Z' },
      { kind: 'SUSPENSION', end: '2027년 1월 15일 오전 12:30' },
    ],
    [
      'a suspension without an end',
      { status: 'SUSPENDED', suspendedUntil: null },
      { kind: 'SUSPENSION', end: null },
    ],
    ['a ban', { status: 'BANNED' }, { kind: 'PERMANENT_BAN', end: null }],
  ] as const)('reads %s from the session', (_name, restriction, summary) => {
    expect(toRestrictionSummary(restriction)).toEqual(summary);
  });

  it('is about the measure that keeps the member out the longest', () => {
    const warning = measure({ id: 'w', actionType: 'WARNING', effectiveUntil: null });
    const short = measure({ id: 's', effectiveUntil: '2026-12-30T06:00:00.000Z' });
    const long = measure({ id: 'l' });
    const openEnded = measure({ id: 'o', effectiveUntil: null });
    const ban = measure({ id: 'b', actionType: 'PERMANENT_BAN', effectiveUntil: null });
    expect(leadingRestriction([warning])).toBeNull();
    expect(leadingRestriction([warning, short, long])?.id).toBe('l');
    expect(leadingRestriction([long, openEnded, short])?.id).toBe('o');
    expect(leadingRestriction([openEnded, ban, long])?.id).toBe('b');
  });

  it('draws the measure, and the others in force beside it', () => {
    const hidden = measure({ id: 'restriction.e2', actionType: 'CONTENT_RESTRICTION' });
    const restriction = toRestriction(detail(), [measure(), hidden], now);
    expect(restriction).toMatchObject({
      id: 'sanction.e1',
      kind: 'SUSPENSION',
      reason: 'SEXUAL_HARASSMENT',
      start: '2026년 12월 16일 오후 3:00',
      end: '2027년 1월 15일 오후 3:00',
      scope: 'SERVICE',
      basis: 'SERIOUS_OR_REPEATED_VIOLATION',
      appeal: null,
    });
    expect(restriction.others.map(({ id }) => id)).toEqual(['restriction.e2']);
  });

  it.each([
    ['OPEN', 'reviewing'],
    ['WAITING_OPERATOR', 'reviewing'],
    ['WAITING_USER', 'asked'],
    ['RESOLVED', 'reviewed'],
    ['CLOSED', 'reviewed'],
  ] as const)('says where an appeal %s stands (%s)', (status, state) => {
    const appeal = { id: 't1', status, submittedAt: '2026-12-18T03:00:00.000Z' };
    expect(toRestriction(detail(appeal), [], now).appeal).toEqual({
      inquiryId: 't1',
      sentAt: '12월 18일',
      state,
    });
  });
});
