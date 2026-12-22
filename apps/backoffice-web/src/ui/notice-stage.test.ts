import { describe, expect, it } from 'vitest';
import { noticeStage } from './notice-stage';

const NOW = '2026-12-01T01:00:00.000Z';
const AFTER = '2026-12-01T01:00:00.001Z';
const BEFORE = '2026-12-01T00:59:59.999Z';

describe('noticeStage', () => {
  it.each([
    ['a draft with a start ahead', 'DRAFT', AFTER, null, 'draft'],
    ['a draft whose start passed', 'DRAFT', BEFORE, null, 'draft'],
    ['a start ahead', 'PUBLISHED', AFTER, null, 'scheduled'],
    ['a start at this instant', 'PUBLISHED', NOW, null, 'live'],
    ['an end ahead', 'PUBLISHED', BEFORE, AFTER, 'live'],
    ['an end at this instant', 'PUBLISHED', BEFORE, NOW, 'ended'],
    ['a withdrawn notice before its end', 'WITHDRAWN', BEFORE, AFTER, 'withdrawn'],
  ] as const)('reads %s', (_, status, publishedAt, expiresAt, stage) => {
    expect(noticeStage({ status, publishedAt, expiresAt }, NOW)).toBe(stage);
  });

  it('compares instants, not text, when an offset differs', () => {
    expect(
      noticeStage(
        { status: 'PUBLISHED', publishedAt: '2026-12-01T10:00:00.000+09:00', expiresAt: null },
        NOW,
      ),
    ).toBe('live');
  });
});
