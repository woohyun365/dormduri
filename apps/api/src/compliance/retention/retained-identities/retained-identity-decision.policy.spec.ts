import { describe, expect, it } from 'vitest';
import { resolveRetainedIdentityDecision } from './retained-identity-decision.policy.js';
import { resolveEnforcementRecordWindowStart } from '../catalogue/retention-periods.js';

describe('retained-identity-decision.policy', () => {
  it('legal hold가 report/enforcement보다 우선한다', () => {
    const deletedAt = new Date('2026-05-12T00:00:00.000Z');

    expect(
      resolveRetainedIdentityDecision({
        deletedAt,
        reportOpen: true,
        enforcementRecord: true,
        legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
      }),
    ).toMatchObject({
      retentionCaseReason: 'LEGAL_HOLD',
      legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
    });
  });

  it.each([
    'LAW_ENFORCEMENT_REQUEST',
    'INTERNAL_DISPUTE_REVIEW',
    'SAFETY_INCIDENT',
    'ADMIN_LEGAL_REVIEW',
  ] as const)('%s legal hold는 수동 보존 만료일과 함께 LEGAL_HOLD로 분류한다', (reason) => {
    const deletedAt = new Date('2026-05-12T00:00:00.000Z');
    const manualRetentionUntil = new Date('2029-05-12T00:00:00.000Z');

    expect(
      resolveRetainedIdentityDecision({
        deletedAt,
        legalHoldReason: reason,
        manualRetentionUntil,
      }),
    ).toEqual({
      retentionCaseReason: 'LEGAL_HOLD',
      legalHoldReason: reason,
      holdUntil: manualRetentionUntil,
    });
  });

  it('report/enforcement/dispute가 일반 account deletion보다 우선한다', () => {
    const deletedAt = new Date('2026-05-12T00:00:00.000Z');

    expect(resolveRetainedIdentityDecision({ deletedAt, disputeOpen: true })).toMatchObject({
      retentionCaseReason: 'DISPUTE_RESPONSE',
    });
    expect(resolveRetainedIdentityDecision({ deletedAt, reportOpen: true })).toMatchObject({
      retentionCaseReason: 'REPORT_REVIEW',
    });
    expect(resolveRetainedIdentityDecision({ deletedAt, enforcementRecord: true })).toMatchObject({
      retentionCaseReason: 'ENFORCEMENT_RECORD',
    });
    expect(resolveRetainedIdentityDecision({ deletedAt })).toMatchObject({
      retentionCaseReason: 'ACCOUNT_DELETION',
      // 5 days minus the one-hour disposal margin.
      holdUntil: new Date('2026-05-16T23:00:00.000Z'),
    });
  });

  it('여러 보존 사유가 함께면 분쟁 > 신고 > 제재 순서로 하나를 고르고 3년 보존한다', () => {
    const deletedAt = new Date('2026-05-12T00:00:00.000Z');
    const holdUntil = new Date('2029-05-11T00:00:00.000Z');

    expect(
      resolveRetainedIdentityDecision({
        deletedAt,
        disputeOpen: true,
        reportOpen: true,
        enforcementRecord: true,
      }),
    ).toEqual({ retentionCaseReason: 'DISPUTE_RESPONSE', legalHoldReason: null, holdUntil });
    expect(
      resolveRetainedIdentityDecision({ deletedAt, reportOpen: true, enforcementRecord: true }),
    ).toEqual({ retentionCaseReason: 'REPORT_REVIEW', legalHoldReason: null, holdUntil });
  });

  it('제재 기록 조회 창은 탈퇴 시각 전 3년(보존 기간과 같은 1,095일)에서 시작한다', () => {
    expect(resolveEnforcementRecordWindowStart(new Date('2029-05-11T00:00:00.000Z'))).toEqual(
      new Date('2026-05-12T00:00:00.000Z'),
    );
  });
});
