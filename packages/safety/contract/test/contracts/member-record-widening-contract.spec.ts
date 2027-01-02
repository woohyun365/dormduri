import { describe, expect, it } from 'vitest';
import {
  enforcementNoticeDetailResponseSchema,
  enforcementNoticeListResponseSchema,
  listEnforcementNoticesQuerySchema,
  listReportsQuerySchema,
  reportDetailResponseSchema,
  reportListResponseSchema,
  safetyRecordSummarySchema,
  safetyRecordYearsSchema,
} from '@repo/safety-contract';

// The member report and enforcement notice contracts take the shapes the report states, the sanction ledger and the
// content measures give, and refuse the shapes before them.
const serverTime = '2026-12-20T00:00:00.000Z';
const closedTime = '2026-12-21T00:00:00.000Z';

const receivedItem = {
  id: 'report-1',
  targetType: 'PROFILE',
  targetNickname: '지우',
  targetWithdrawn: false,
  reason: 'FALSE_PROFILE',
  receivedAt: serverTime,
  status: 'RECEIVED',
  reviewStartedAt: null,
  closedAt: null,
  outcome: null,
} as const;

const listOf = (item: Record<string, unknown>) => ({
  items: [item],
  pageInfo: { hasNextPage: false, nextCursor: null },
});

const ledgerNotice = {
  id: 'sanction.sanction-1',
  actionType: 'SUSPENSION',
  reasonCategory: 'THREAT',
  status: 'ACTIVE',
  seasonLabel: null,
  scope: 'SERVICE',
  policyBasis: 'SERIOUS_OR_REPEATED_VIOLATION',
  effectiveFrom: serverTime,
  effectiveUntil: '2026-12-27T00:00:00.000Z',
  createdAt: serverTime,
} as const;

describe('member report contract', () => {
  it('신고 목록 항목은 단계 셋과 단계 시각·처리 결과 칸을 받는다', () => {
    expect(reportListResponseSchema.parse(listOf(receivedItem)).items[0]).toEqual(receivedItem);

    for (const status of ['RECEIVED', 'IN_REVIEW', 'RESOLVED'] as const) {
      expect(
        reportListResponseSchema.parse(listOf({ ...receivedItem, status })).items[0]?.status,
      ).toBe(status);
    }

    expect(
      reportListResponseSchema.parse(
        listOf({
          ...receivedItem,
          status: 'RESOLVED',
          reviewStartedAt: serverTime,
          closedAt: closedTime,
          outcome: 'ACTION_TAKEN',
        }),
      ).items[0],
    ).toMatchObject({ closedAt: closedTime, outcome: 'ACTION_TAKEN' });
  });

  it('신고한 상대는 닉네임과 탈퇴 여부로만 받고, 글로 만든 이름은 거절한다', () => {
    const nobody = { ...receivedItem, targetNickname: null };
    for (const item of [nobody, { ...nobody, targetWithdrawn: true }]) {
      expect(reportListResponseSchema.parse(listOf(item)).items[0]).toEqual(item);
    }
    expect(
      reportListResponseSchema.safeParse(listOf({ ...receivedItem, targetLabel: '지우님' }))
        .success,
    ).toBe(false);
  });

  it.each(['targetNickname', 'targetWithdrawn', 'reviewStartedAt', 'closedAt', 'outcome'] as const)(
    '신고 목록 항목은 %s 칸이 빠지면 거절한다',
    (missing) => {
      const item = Object.fromEntries(
        Object.entries(receivedItem).filter(([name]) => name !== missing),
      );

      expect(reportListResponseSchema.safeParse(listOf(item)).success).toBe(false);
    },
  );

  it('신고 목록 항목은 모르는 단계, 운영 결과 DISMISSED, 운영 판단 칸을 거절한다', () => {
    for (const item of [
      { ...receivedItem, status: 'UNDER_REVIEW' },
      { ...receivedItem, status: 'SUBMITTED' },
      { ...receivedItem, status: 'RESOLVED', outcome: 'DISMISSED' },
      { ...receivedItem, status: 'RESOLVED', resolution: 'NO_ACTION' },
      { ...receivedItem, operatorNote: 'internal note' },
      { ...receivedItem, sanctionType: 'SUSPENSION' },
    ]) {
      expect(reportListResponseSchema.safeParse(listOf(item)).success).toBe(false);
    }
  });

  it('신고 목록 query는 진행 거름과 시즌 거름을 optional로 받고 모르는 값을 거절한다', () => {
    expect(listReportsQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(listReportsQuerySchema.parse({ progress: 'OPEN', seasonId: 'season-1' })).toMatchObject({
      progress: 'OPEN',
      seasonId: 'season-1',
    });
    expect(listReportsQuerySchema.parse({ progress: 'RESOLVED' })).toMatchObject({
      progress: 'RESOLVED',
    });
    expect(listReportsQuerySchema.safeParse({ progress: 'IN_REVIEW' }).success).toBe(false);
    expect(listReportsQuerySchema.safeParse({ seasonId: '' }).success).toBe(false);
    expect(listReportsQuerySchema.safeParse({ riskTier: 'HIGH' }).success).toBe(false);
  });

  it('신고 하나 읽기는 단계·처리 결과·본인 제출·본인 이의 문의만 받는다', () => {
    const report = {
      ...receivedItem,
      status: 'RESOLVED',
      reviewStartedAt: serverTime,
      closedAt: closedTime,
      outcome: 'NO_ACTION',
      submission: {
        detail: '프로필 정보가 사실과 달라요.',
        optionalActionResult: { action: 'BLOCK_TARGET', status: 'SUCCEEDED', code: null },
        seasonId: 'season-1',
        seasonLabel: '2026년 2학기',
      },
      appeal: { id: 'ticket-1', status: 'WAITING_OPERATOR', submittedAt: closedTime },
    };

    expect(reportDetailResponseSchema.parse({ report })).toEqual({ report });
    expect(
      reportDetailResponseSchema.parse({
        report: {
          ...report,
          status: 'RECEIVED',
          reviewStartedAt: null,
          closedAt: null,
          outcome: null,
          appeal: null,
        },
      }).report.appeal,
    ).toBeNull();

    for (const extra of [
      { outcome: 'DISMISSED' },
      { riskTier: 'HIGH' },
      { targetSanction: { type: 'SUSPENSION', until: closedTime } },
      { appeal: { id: 'ticket-1', status: 'ESCALATED', submittedAt: closedTime } },
      { submission: { ...report.submission, evidenceAttachmentCount: 0 } },
    ]) {
      expect(
        reportDetailResponseSchema.safeParse({ report: { ...report, ...extra } }).success,
      ).toBe(false);
    }
  });

  it('기록 요약은 시즌별 수와 시즌 밖 수만 받는다', () => {
    const summary = {
      seasons: [
        { seasonId: 'season-1', seasonLabel: '2026년 2학기', reportCount: 2, enforcementCount: 1 },
      ],
      outsideSeason: { reportCount: 0, enforcementCount: 0 },
    };

    expect(safetyRecordSummarySchema.parse(summary)).toEqual(summary);
    expect(
      safetyRecordSummarySchema.safeParse({
        ...summary,
        outsideSeason: { reportCount: -1, enforcementCount: 0 },
      }).success,
    ).toBe(false);
    expect(safetyRecordSummarySchema.safeParse({ ...summary, cursor: 'next' }).success).toBe(false);
  });

  it('기록이 있는 해는 네 자리 수의 목록이고 다른 칸을 받지 않는다', () => {
    expect(safetyRecordYearsSchema.parse({ years: [2027, 2026] })).toEqual({ years: [2027, 2026] });
    expect(safetyRecordYearsSchema.parse({ years: [] })).toEqual({ years: [] });
    for (const body of [{ years: ['2027'] }, { years: [27] }, { years: [2027], count: 1 }, {}]) {
      expect(safetyRecordYearsSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it('두 목록은 네 자리 해 하나로 거르고 진행 상태와 함께 받는다', () => {
    for (const schema of [listReportsQuerySchema, listEnforcementNoticesQuerySchema]) {
      expect(schema.parse({ year: '2026' })).toMatchObject({ year: 2026 });
      expect(schema.parse({}).year).toBeUndefined();
      for (const year of ['', '26', '2026.5', '작년', '20266', ['2026', '2027']]) {
        expect(schema.safeParse({ year }).success, JSON.stringify(year)).toBe(false);
      }
    }
    expect(listReportsQuerySchema.parse({ year: '2026', progress: 'OPEN' })).toMatchObject({
      year: 2026,
      progress: 'OPEN',
    });
  });
});

describe('member enforcement notice contract', () => {
  it('조치 고지는 장부·임시조치 값과 장부 id 모양을 받는다', () => {
    for (const actionType of [
      'FEEDBACK',
      'WARNING',
      'CONTENT_RESTRICTION',
      'SUSPENSION',
      'PERMANENT_BAN',
      'CONTENT_HIDDEN',
    ] as const) {
      expect(
        enforcementNoticeListResponseSchema.parse(listOf({ ...ledgerNotice, actionType })).items[0]
          ?.actionType,
      ).toBe(actionType);
    }

    expect(
      enforcementNoticeListResponseSchema.parse(
        listOf({
          ...ledgerNotice,
          id: 'content-measure.measure-1',
          actionType: 'CONTENT_HIDDEN',
          effectiveUntil: null,
        }),
      ).items[0]?.id,
    ).toBe('content-measure.measure-1');
  });

  it.each([
    'MATCHING_RESTRICTION',
    'CHAT_RESTRICTION',
    'ACCOUNT_RESTRICTION',
    'CONTENT_VISIBILITY_RESTRICTION',
  ])('조치 고지는 장부가 쓰지 않는 옛 조치 이름 %s를 거절한다', (actionType) => {
    expect(
      enforcementNoticeListResponseSchema.safeParse(listOf({ ...ledgerNotice, actionType }))
        .success,
    ).toBe(false);
  });

  it('조치 고지는 모르는 조치 종류와 신고인·운영 판단 칸을 거절한다', () => {
    for (const notice of [
      { ...ledgerNotice, actionType: 'BAN' },
      { ...ledgerNotice, actionType: 'DELETE_ACCOUNT' },
      { ...ledgerNotice, reportId: 'report-1' },
      { ...ledgerNotice, severity: 'CRITICAL' },
      { ...ledgerNotice, operatorNote: 'internal note' },
    ]) {
      expect(enforcementNoticeListResponseSchema.safeParse(listOf(notice)).success).toBe(false);
    }
  });

  it('조치 고지 목록 query는 진행 거름과 시즌 거름을 optional로 받는다', () => {
    expect(listEnforcementNoticesQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(
      listEnforcementNoticesQuerySchema.parse({ status: 'ACTIVE', seasonId: 'season-1' }),
    ).toMatchObject({ status: 'ACTIVE', seasonId: 'season-1' });
    expect(listEnforcementNoticesQuerySchema.safeParse({ status: 'LIFTED' }).success).toBe(false);
  });

  it('조치 고지 하나 읽기는 고지 칸과 본인 이의 문의를 받는다', () => {
    const notice = {
      ...ledgerNotice,
      appeal: { id: 'ticket-2', status: 'OPEN', submittedAt: closedTime },
    };

    expect(enforcementNoticeDetailResponseSchema.parse({ notice })).toEqual({ notice });
    expect(
      enforcementNoticeDetailResponseSchema.parse({ notice: { ...notice, appeal: null } }).notice
        .appeal,
    ).toBeNull();
    expect(
      enforcementNoticeDetailResponseSchema.safeParse({ notice: { ...ledgerNotice } }).success,
    ).toBe(false);
    expect(
      enforcementNoticeDetailResponseSchema.safeParse({
        notice: { ...notice, reporterUserId: 'reporter-user' },
      }).success,
    ).toBe(false);
  });

  it('조치 고지 하나 읽기는 결정된 이의의 최종 결정과 이의 결정으로 생긴 조치라는 표시를 받는다', () => {
    const appeal = { id: 'ticket-2', status: 'CLOSED', submittedAt: serverTime };
    const decided = {
      ...ledgerNotice,
      appeal: { ...appeal, appealDecision: { outcome: 'UPHELD', decidedAt: closedTime } },
    };
    const fromDecision = { ...ledgerNotice, appeal: null, fromAppealDecision: true };

    for (const notice of [decided, fromDecision]) {
      expect(enforcementNoticeDetailResponseSchema.parse({ notice })).toEqual({ notice });
    }
    for (const notice of [
      { ...decided, appeal: { ...appeal, appealDecision: { outcome: 'DISMISSED' } } },
      { ...fromDecision, fromAppealDecision: false },
      { ...decided, appeal: { ...decided.appeal, reason: '운영 메모' } },
    ]) {
      expect(enforcementNoticeDetailResponseSchema.safeParse({ notice }).success).toBe(false);
    }
  });
});
