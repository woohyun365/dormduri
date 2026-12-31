import { enforcementActionTypeSchema, type ReportDetail } from '@repo/safety-contract';
import { describe, expect, it } from 'vitest';
import { measureAppealKind, toBlockRow, toMeasureDetail, toReportDetail } from './safetyAnswers';
import { measureLabels } from './safetyCopy';

const now = new Date('2026-12-23T03:00:00.000Z');
const report: ReportDetail = {
  id: 'r1',
  targetType: 'PROFILE',
  targetNickname: '푸른고래',
  targetWithdrawn: false,
  reason: 'FALSE_PROFILE',
  receivedAt: '2026-12-09T15:30:00.000Z',
  status: 'RESOLVED',
  reviewStartedAt: null,
  closedAt: '2026-12-11T03:00:00.000Z',
  outcome: 'NO_ACTION',
  submission: {
    detail: '',
    optionalActionResult: null,
    seasonId: null,
    seasonLabel: null,
  },
  appeal: { id: 'q1', status: 'OPEN', submittedAt: '2026-12-12T03:00:00.000Z' },
};

describe('the answers as the safety pages draw them', () => {
  it('draws a report with the Korean day of each stage it went through', () => {
    expect(toReportDetail(report, now)).toMatchObject({
      targetNickname: '푸른고래',
      targetWithdrawn: false,
      receivedAt: '12월 10일',
      stage: 'RESOLVED',
      stages: { RECEIVED: '12월 10일', IN_REVIEW: null, RESOLVED: '12월 11일' },
      result: 'NO_ACTION',
      detail: null,
      block: 'none',
      appeal: { inquiryId: 'q1', status: 'OPEN', sentAt: '12월 12일' },
    });
  });

  it.each([
    ['SUCCEEDED', 'done'],
    ['FAILED', 'failed'],
    ['SKIPPED', 'failed'],
  ] as const)('says a block asked with the report that %s as %s', (status, block) => {
    const optionalActionResult = { action: 'BLOCK_TARGET', status } as const;
    const submission = { ...report.submission, optionalActionResult };
    expect(toReportDetail({ ...report, submission }, now).block).toBe(block);
  });

  it('draws a measure without an end and without an appeal', () => {
    const notice = {
      id: 'sanction.e1',
      actionType: 'PERMANENT_BAN',
      reasonCategory: 'THREAT',
      status: 'ACTIVE',
      seasonLabel: null,
      scope: 'SERVICE',
      policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
      effectiveFrom: '2026-12-10T03:00:00.000Z',
      effectiveUntil: null,
      createdAt: '2026-12-10T03:00:00.000Z',
      appeal: null,
    } as const;
    expect(toMeasureDetail(notice, now)).toMatchObject({
      start: '12월 10일',
      end: null,
      active: true,
      scope: 'SERVICE',
      season: null,
      basis: 'SERIOUS_OR_REPEATED_VIOLATION',
      appeal: null,
    });
  });

  it.each([['REVOKED'], ['REPLACED'], ['RESTORED'], [undefined]] as const)(
    'keeps how an operator took a measure back (%s)',
    (closure) => {
      const notice = {
        id: 'sanction.e2',
        actionType: 'SUSPENSION',
        reasonCategory: 'THREAT',
        status: 'ENDED',
        seasonLabel: null,
        scope: 'SERVICE',
        policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
        effectiveFrom: '2026-12-10T03:00:00.000Z',
        effectiveUntil: '2026-12-11T03:00:00.000Z',
        createdAt: '2026-12-10T03:00:00.000Z',
        appeal: null,
        closure,
      } as const;
      expect(toMeasureDetail(notice, now)).toMatchObject({ active: false, closure });
    },
  );

  it('draws a block of a member who can no longer be seen without a name', () => {
    const block = {
      id: 'b1',
      blockedUserId: 'u1',
      blockedAt: '2025-11-20T03:00:00.000Z',
      note: null,
      visibility: 'NO_LONGER_VISIBLE',
      displayName: null,
    } as const;
    expect(toBlockRow(block)).toEqual({
      id: 'b1',
      displayName: null,
      blockedAt: '2025년 11월 20일',
      note: null,
    });
  });
});

describe('the measures', () => {
  // The names of what the sanction ledger writes (Owner RP8-Q3) and of a replaced nickname.
  it('names the seven kinds the service writes', () => {
    expect({
      FEEDBACK: measureLabels.FEEDBACK,
      WARNING: measureLabels.WARNING,
      CONTENT_RESTRICTION: measureLabels.CONTENT_RESTRICTION,
      SUSPENSION: measureLabels.SUSPENSION,
      PERMANENT_BAN: measureLabels.PERMANENT_BAN,
      CONTENT_HIDDEN: measureLabels.CONTENT_HIDDEN,
      NICKNAME_REPLACED: measureLabels.NICKNAME_REPLACED,
    }).toEqual({
      FEEDBACK: '프로필 확인 안내',
      WARNING: '경고',
      CONTENT_RESTRICTION: '룸메 찾기·매칭 제한',
      SUSPENSION: '이용 정지',
      PERMANENT_BAN: '영구 이용 정지',
      CONTENT_HIDDEN: '글 가림',
      NICKNAME_REPLACED: '닉네임 변경',
    });
  });

  it('appeals hidden content and a replaced nickname as temporary restrictions, every other kind as a sanction', () => {
    const temporary = enforcementActionTypeSchema.options.filter(
      (action) => measureAppealKind(action) === 'TEMPORARY_RESTRICTION',
    );
    expect(temporary.sort()).toEqual(['CONTENT_HIDDEN', 'NICKNAME_REPLACED']);
  });
});
