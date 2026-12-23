import { describe, expect, it } from 'vitest';
import { authEventDailyQuerySchema } from '@repo/shared/backoffice';
import {
  authEventHref,
  authEventPeriod,
  EVENT_PERIODS,
  readAuthEventAddress,
} from './auth-event-address';

describe('the address of 인증 사건', () => {
  it('reads what its own links write and opens 30 days for anything else', () => {
    for (const address of [{ days: 7 }, { days: 90, type: 'LOGIN_FAILURE' }] as const) {
      const { searchParams } = new URL(authEventHref(address), 'http://console.test');
      expect(readAuthEventAddress(Object.fromEntries(searchParams))).toEqual(address);
    }
    expect(readAuthEventAddress({})).toEqual({ days: 30 });
    expect(readAuthEventAddress({ days: '365' })).toEqual({ days: 30 });
    expect(readAuthEventAddress({ type: 'not a type' })).toEqual({ days: 30 });
    // The API answers a kind nobody records with an empty list, under a field that says every kind.
    expect(readAuthEventAddress({ days: '90', type: 'NOT_A_KIND' })).toEqual({ days: 30 });
  });

  it('counts the days in Korea time, today included', () => {
    // 15:00 UTC is midnight in Korea.
    expect(authEventPeriod(7, new Date('2026-12-23T14:59:59.000Z'))).toEqual({
      from: '2026-12-17',
      to: '2026-12-23',
    });
    expect(authEventPeriod(7, new Date('2026-12-23T15:00:00.000Z'))).toEqual({
      from: '2026-12-18',
      to: '2026-12-24',
    });
  });

  it('asks for no period the API refuses', () => {
    for (const days of EVENT_PERIODS) {
      const period = authEventPeriod(days, new Date('2026-12-23T03:00:00.000Z'));
      expect(authEventDailyQuerySchema.safeParse(period).success).toBe(true);
    }
  });
});
