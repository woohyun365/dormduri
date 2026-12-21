import { describe, expect, it } from 'vitest';
import {
  listEnforcementNoticesQuerySchema,
  listReportsQuerySchema,
  reportRateLimitErrorSchema,
} from '@repo/safety-contract';

describe('report rate limit error contract', () => {
  const error = { code: 'REPORT_RATE_LIMITED', retryAt: '2026-12-21T06:00:00.000Z' };

  it('신고 빈도 제한 429 본문에서 code와 다시 시도 시각만 읽고 API 오류의 다른 칸은 버린다', () => {
    expect(
      reportRateLimitErrorSchema.parse({
        ...error,
        message: '잠시 뒤 다시 시도해 주세요.',
        statusCode: 429,
        retryAfterSeconds: 60,
      }),
    ).toEqual(error);
  });

  it('다른 오류 code와 다시 시도 시각이 없거나 시각이 아닌 본문은 거절한다', () => {
    for (const body of [
      { ...error, code: 'TOO_MANY_REQUESTS' },
      { ...error, code: 'SUPPORT_TICKET_RATE_LIMITED' },
      { code: error.code },
      { ...error, retryAt: null },
      { ...error, retryAt: '2026-12-21' },
    ]) {
      expect([body, reportRateLimitErrorSchema.safeParse(body).success]).toEqual([body, false]);
    }
  });
});

describe.each([
  ['신고 목록', listReportsQuerySchema, { progress: 'RESOLVED' }],
  ['조치 고지 목록', listEnforcementNoticesQuerySchema, { status: 'ENDED' }],
] as const)('%s query의 시즌 밖 거름', (_name, schema, otherFilter) => {
  it('시즌 밖 거름을 optional로 받고 다른 거름과 함께 쓸 수 있다', () => {
    expect(schema.parse({})).toEqual({ limit: 20 });
    expect(schema.parse({ ...otherFilter, seasonScope: 'OUTSIDE_SEASON' })).toEqual({
      ...otherFilter,
      limit: 20,
      seasonScope: 'OUTSIDE_SEASON',
    });
  });

  it('한 번 읽은 query를 다시 읽어도 값이 같다', () => {
    const parsed = schema.parse({ limit: '10', seasonScope: 'OUTSIDE_SEASON' });
    expect(schema.parse(parsed)).toEqual(parsed);
  });

  it('seasonId와 함께 보내면 시즌 밖 거름 칸의 오류로 거절하고 seasonId만은 그대로 받는다', () => {
    const both = schema.safeParse({ seasonId: 'season-1', seasonScope: 'OUTSIDE_SEASON' });
    expect(both.error?.issues.map((issue) => issue.path)).toEqual([['seasonScope']]);
    expect(schema.parse({ seasonId: 'season-1' })).toEqual({ limit: 20, seasonId: 'season-1' });
  });

  it('모르는 시즌 밖 거름 값은 거절한다', () => {
    for (const seasonScope of ['', 'true', 'OUTSIDE', 'IN_SEASON', null]) {
      expect([seasonScope, schema.safeParse({ seasonScope }).success]).toEqual([
        seasonScope,
        false,
      ]);
    }
  });
});
