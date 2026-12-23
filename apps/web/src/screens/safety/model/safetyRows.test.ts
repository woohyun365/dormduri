import { describe, expect, it } from 'vitest';
import { formatBlockDate } from './safetyRows';

describe('formatBlockDate', () => {
  it('writes the day in Korean time with its year', () => {
    expect(formatBlockDate('2026-12-13T03:00:00Z')).toBe('2026년 12월 13일');
    expect(formatBlockDate('2025-11-20T03:00:00Z')).toBe('2025년 11월 20일');
  });

  it('takes the Korean day when UTC is still on the day before', () => {
    expect(formatBlockDate('2026-12-31T15:00:00Z')).toBe('2027년 1월 1일');
  });
});
