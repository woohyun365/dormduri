import { describe, expect, it } from 'vitest';
import {
  resolveSupportTicketRetryAt,
  SUPPORT_TICKET_RATE_LOOKBACK_MS,
  SUPPORT_TICKET_RATE_READ_LIMIT,
} from './support-ticket-rate-limit.policy.js';

const now = new Date('2026-12-21T12:00:00.000Z');
const MINUTE_MS = 60_000;

/** Creation times this many minutes before now, latest first as the repository reads them. */
function minutesAgo(...minutes: number[]): Date[] {
  return minutes.map((value) => new Date(now.getTime() - value * MINUTE_MS));
}

function retryAt(latestCreatedAts: Date[]): string | null {
  return resolveSupportTicketRetryAt({ latestCreatedAts, now })?.toISOString() ?? null;
}

describe('support ticket rate limit policy', () => {
  it('24시간 안의 최근 10건만 읽으면 두 한도를 판정할 수 있다', () => {
    expect(SUPPORT_TICKET_RATE_LOOKBACK_MS).toBe(24 * 60 * MINUTE_MS);
    expect(SUPPORT_TICKET_RATE_READ_LIMIT).toBe(10);
  });

  it('한 시간에 5건까지 받고 여섯째는 가장 오래된 문의가 창을 나갈 때까지 막는다', () => {
    expect(retryAt([])).toBeNull();
    expect(retryAt(minutesAgo(1, 2, 3, 4))).toBeNull();
    expect(retryAt(minutesAgo(1, 2, 3, 4, 50))).toBe('2026-12-21T12:10:00.000Z');
  });

  it('창 끝에 닿은 문의는 세지 않는다', () => {
    expect(retryAt(minutesAgo(1, 2, 3, 4, 60))).toBeNull();
    expect(retryAt([...minutesAgo(1, 2, 3, 4), new Date(now.getTime() - 60 * MINUTE_MS + 1)])).toBe(
      '2026-12-21T12:00:00.001Z',
    );
  });

  it('24시간에 10건까지 받고 열한째는 가장 오래된 문의가 창을 나갈 때까지 막는다', () => {
    const nine = minutesAgo(120, 180, 240, 300, 360, 420, 480, 540, 600);
    expect(retryAt(nine)).toBeNull();
    expect(retryAt([...nine, ...minutesAgo(1200)])).toBe('2026-12-21T16:00:00.000Z');
  });

  it('두 한도가 함께 차면 더 늦은 시각을 준다', () => {
    const hourly = minutesAgo(1, 2, 3, 4, 50);
    expect(retryAt([...hourly, ...minutesAgo(120, 180, 240, 300, 1200)])).toBe(
      '2026-12-21T16:00:00.000Z',
    );
    expect(retryAt([...hourly, ...minutesAgo(120, 180, 240, 300, 1435)])).toBe(
      '2026-12-21T12:10:00.000Z',
    );
  });
});
