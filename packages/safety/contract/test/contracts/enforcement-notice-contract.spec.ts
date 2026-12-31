import { describe, expect, it } from 'vitest';
import {
  enforcementNoticeListResponseSchema,
  listEnforcementNoticesQuerySchema,
} from '@repo/safety-contract';

const serverTime = '2026-07-03T00:00:00.000Z';

describe('enforcement notice shared contract', () => {
  it('피신고인 본인용 제재/제한 내역 list query와 공개 응답 필드만 허용한다', () => {
    expect(listEnforcementNoticesQuerySchema.parse({ limit: '10' })).toMatchObject({ limit: 10 });

    expect(
      enforcementNoticeListResponseSchema.parse({
        items: [
          {
            id: 'sanction.sanction-1',
            actionType: 'CONTENT_RESTRICTION',
            reasonCategory: 'HATE_OR_DISCRIMINATION',
            status: 'ACTIVE',
            seasonLabel: '2026년 2학기',
            scope: 'SEASON_MATCHING',
            policyBasis: 'VIOLATING_CONTENT',
            effectiveFrom: serverTime,
            effectiveUntil: '2026-08-31T00:00:00.000Z',
            createdAt: serverTime,
          },
        ],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }),
    ).toMatchObject({ items: [{ actionType: 'CONTENT_RESTRICTION' }] });

    expect(() =>
      enforcementNoticeListResponseSchema.parse({
        items: [
          {
            id: 'sanction.sanction-1',
            actionType: 'CONTENT_RESTRICTION',
            reasonCategory: 'POLICY_VIOLATION',
            status: 'ACTIVE',
            seasonLabel: '2026년 2학기',
            scope: 'SEASON_MATCHING',
            policyBasis: 'VIOLATING_CONTENT',
            effectiveFrom: serverTime,
            effectiveUntil: '2026-08-31T00:00:00.000Z',
            createdAt: serverTime,
            reporterUserId: 'reporter-user',
            rawEvidence: 'raw report detail',
          },
        ],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }),
    ).toThrow();
  });
});
