import { describe, expect, it } from 'vitest';
import {
  productMetricsQuerySchema,
  productMetricsResponseSchema,
} from '@repo/product-metrics-contract';

const report = {
  range: 'FOUR_WEEKS',
  campus: null,
  countingSince: '2027-01-01',
  days: {
    startsOn: '2027-01-04',
    endsOn: '2027-01-31',
    visitDaysNotCounted: 1,
    signupDaysNotCounted: 0,
  },
  steps: { visited: 120, signupOpened: 60, schoolEmailVerified: 40, signedUp: 30 },
  channels: [
    {
      channel: 'SEARCH',
      visited: 80,
      signedUp: 20,
      stayedAfterFourWeeks: { initial: 20, stayed: 12 },
    },
  ],
  weeks: [
    {
      startsOn: '2027-01-04',
      active: 0,
      previousSeasonActive: null,
      withdrew: 0,
      reportsReceived: null,
      blocked: 2,
    },
  ],
  signupCohorts: [
    {
      weekStartsOn: '2027-01-04',
      weeks: [
        { weeksLater: 0, share: { initial: 20, stayed: 18 } },
        { weeksLater: 1, share: null },
      ],
    },
  ],
  seasonCohorts: [],
};

describe('제품 분석 보고서', () => {
  it('0과 세지 않음을 구분해 담는다', () => {
    expect(productMetricsResponseSchema.parse(report)).toEqual(report);
  });

  it('남은 수가 처음 인원보다 많거나 계약에 없는 칸이 있으면 거절한다', () => {
    const [cohort] = report.signupCohorts;
    expect(
      productMetricsResponseSchema.safeParse({
        ...report,
        signupCohorts: [
          { ...cohort, weeks: [{ weeksLater: 0, share: { initial: 1, stayed: 2 } }] },
        ],
      }).success,
    ).toBe(false);
    expect(productMetricsResponseSchema.safeParse({ ...report, userIds: [] }).success).toBe(false);
  });

  it('기간을 고르지 않으면 최근 4주이고 목록 밖 캠퍼스는 받지 않는다', () => {
    expect(productMetricsQuerySchema.parse({})).toEqual({ range: 'FOUR_WEEKS' });
    expect(productMetricsQuerySchema.safeParse({ campus: 'SEOUL' }).success).toBe(false);
  });
});
