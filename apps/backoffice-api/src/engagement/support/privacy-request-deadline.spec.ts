import { describe, expect, it } from 'vitest';
import { privacyRequestDueAt, privacyRequestDueWithinBound } from './privacy-request-deadline.js';

const at = (value: string) => new Date(value);

describe('privacy request deadline (support-communication.md SC-R4)', () => {
  it.each([
    ['the first moment of 11 December in Korea', '2026-12-10T15:00:00.000Z'],
    ['noon of 11 December in Korea', '2026-12-11T03:00:00.000Z'],
    ['the last moment of 11 December in Korea', '2026-12-11T14:59:59.999Z'],
  ])('is the end of the tenth Korea day after %s', (_when, createdAt) => {
    expect(privacyRequestDueAt(at(createdAt)).toISOString()).toBe('2026-12-21T14:59:59.999Z');
  });

  it('counts the days across a year end', () => {
    expect(privacyRequestDueAt(at('2026-12-31T14:59:59.999Z')).toISOString()).toBe(
      '2027-01-10T14:59:59.999Z',
    );
  });

  it('bounds the requests due within the given days, and every overdue one', () => {
    // 00:30 of 21 December in Korea, still the 20th in UTC.
    const now = at('2026-12-20T15:30:00.000Z');
    const dueWithin = (createdAt: string, days: number) =>
      at(createdAt) < privacyRequestDueWithinBound(now, days);
    // Came in on the 11th, due today; came in on the 12th, due tomorrow.
    expect(dueWithin('2026-12-11T14:59:59.999Z', 0)).toBe(true);
    expect(dueWithin('2026-12-11T15:00:00.000Z', 0)).toBe(false);
    expect(dueWithin('2026-12-11T15:00:00.000Z', 1)).toBe(true);
    expect(dueWithin('2026-11-01T00:00:00.000Z', 0)).toBe(true);
    // Ten days ahead reaches the ones that came in today.
    expect(dueWithin('2026-12-20T15:30:00.000Z', 10)).toBe(true);
  });
});
