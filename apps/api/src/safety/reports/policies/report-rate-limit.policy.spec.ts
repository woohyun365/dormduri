import { describe, expect, it } from 'vitest';
import {
  REPORT_RATE_LIMIT,
  REPORT_RATE_WINDOW_MS,
  resolveReportRetryAt,
} from './report-rate-limit.policy.js';

const now = new Date('2026-12-22T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

/** Receipt times this many hours before now, latest first as the repository reads them. */
function hoursAgo(...hours: number[]): Date[] {
  return hours.map((value) => new Date(now.getTime() - value * HOUR_MS));
}

describe('report rate limit policy', () => {
  it('24시간에 새 신고 10건이 한도다', () => {
    expect(REPORT_RATE_LIMIT).toBe(10);
    expect(REPORT_RATE_WINDOW_MS).toBe(24 * HOUR_MS);
  });

  it('아홉 건까지는 다음 신고를 받는다', () => {
    expect(resolveReportRetryAt({ latestReceivedAts: [], now })).toBeNull();
    expect(
      resolveReportRetryAt({ latestReceivedAts: hoursAgo(1, 2, 3, 4, 5, 6, 7, 8, 9), now }),
    ).toBeNull();
  });

  it('열 건이면 가장 오래된 신고가 창을 나갈 때까지 막는다', () => {
    expect(
      resolveReportRetryAt({ latestReceivedAts: hoursAgo(1, 2, 3, 4, 5, 6, 7, 8, 9, 20), now }),
    ).toEqual(new Date('2026-12-22T16:00:00.000Z'));
  });

  it('정확히 24시간이 지난 신고는 세지 않는다', () => {
    const nine = hoursAgo(1, 2, 3, 4, 5, 6, 7, 8, 9);
    expect(resolveReportRetryAt({ latestReceivedAts: [...nine, ...hoursAgo(24)], now })).toBeNull();
    expect(
      resolveReportRetryAt({
        latestReceivedAts: [...nine, new Date(now.getTime() - 24 * HOUR_MS + 1)],
        now,
      }),
    ).toEqual(new Date('2026-12-22T12:00:00.001Z'));
  });
});
