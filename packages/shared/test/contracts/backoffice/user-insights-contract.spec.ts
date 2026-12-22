import { describe, expect, it } from 'vitest';
import {
  AUTH_EVENT_MAX_DAYS,
  authEventDailyQuerySchema,
  authEventDailyResponseSchema,
  authEventListQuerySchema,
  authEventListResponseSchema,
  signupFunnelQuerySchema,
  signupFunnelResponseSchema,
} from '@repo/shared/backoffice';

const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const AT = '2026-12-23T03:04:05.000Z';
const count = { date: '2026-12-22', type: 'LOGIN_FAILURE', account: 'NONE', count: 4 };
const daily = {
  from: '2026-12-21',
  to: '2026-12-22',
  counts: [count, { ...count, account: 'SYNTHETIC', count: 1 }, { ...count, date: '2026-12-21' }],
};
const event = {
  id: ID,
  type: 'LOGIN_FAILURE',
  severity: 'WARNING',
  occurredAt: AT,
  account: 'MEMBER',
  emailHashPrefix: '0a1b2c3d',
};
const funnel = {
  days: 7,
  measuredAt: AT,
  signedUpCount: 10,
  emailVerifiedCount: 10,
  firstLoginCount: 6,
};

interface Schema {
  safeParse(value: unknown): {
    success: boolean;
    error?: { issues: readonly { path: PropertyKey[] }[] };
  };
}
const passes = (schema: Schema, value: unknown) => schema.safeParse(value).success;
const issuePaths = (schema: Schema, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('auth event contract', () => {
  it('reads one to ninety whole days', () => {
    expect(AUTH_EVENT_MAX_DAYS).toBe(90);
    for (const schema of [authEventDailyQuerySchema, authEventListQuerySchema]) {
      expect(passes(schema, { from: '2026-12-22', to: '2026-12-22' })).toBe(true);
      expect(passes(schema, { from: '2026-09-24', to: '2026-12-22' })).toBe(true);
      expect(issuePaths(schema, { from: '2026-09-23', to: '2026-12-22' })).toEqual(['to']);
      expect(issuePaths(schema, { from: '2026-12-23', to: '2026-12-22' })).toEqual(['to']);
      expect(passes(schema, { from: AT, to: AT })).toBe(false);
    }
  });

  it('counts a day, type and account once, inside the period', () => {
    expect(authEventDailyResponseSchema.parse(daily)).toEqual(daily);
    expect(issuePaths(authEventDailyResponseSchema, { ...daily, counts: [count, count] })).toEqual([
      'counts.1',
    ]);
    for (const date of ['2026-12-20', '2026-12-23']) {
      expect(
        issuePaths(authEventDailyResponseSchema, { ...daily, counts: [{ ...count, date }] }),
        date,
      ).toEqual(['counts.0']);
    }
    for (const change of [{ count: 0 }, { type: 'LOGIN_SUCCESS' }, { account: 'member' }]) {
      expect(
        passes(authEventDailyResponseSchema, { ...daily, counts: [{ ...count, ...change }] }),
      ).toBe(false);
    }
  });

  it('refuses unknown fields in every request, response and row', () => {
    const period = { from: '2026-12-21', to: '2026-12-22' };
    const list = { events: [event], nextPage: { beforeTime: AT, beforeId: ID } };
    const cases: [string, Schema, object][] = [
      ['daily query', authEventDailyQuerySchema, period],
      ['daily', authEventDailyResponseSchema, daily],
      ['list query', authEventListQuerySchema, period],
      ['list', authEventListResponseSchema, list],
      ['funnel query', signupFunnelQuerySchema, {}],
      ['funnel', signupFunnelResponseSchema, funnel],
    ];
    for (const [name, schema, value] of cases) {
      expect(passes(schema, value), name).toBe(true);
      expect(passes(schema, { ...value, userId: ID }), name).toBe(false);
    }
    expect(
      passes(authEventDailyResponseSchema, { ...daily, counts: [{ ...count, userId: ID }] }),
    ).toBe(false);
    expect(
      passes(authEventListResponseSchema, { ...list, nextPage: { ...list.nextPage, userId: ID } }),
    ).toBe(false);
  });

  it('lists events of any type code, and refuses a member id, an email or an address', () => {
    const period = { from: '2026-12-21', to: '2026-12-22' };
    expect(authEventListQuerySchema.parse({ ...period, type: 'SESSION_REVOKED' })).toEqual({
      ...period,
      type: 'SESSION_REVOKED',
      limit: 50,
    });
    expect(passes(authEventListQuerySchema, { ...period, type: 'LOGIN_2FA_FAILURE' })).toBe(true);
    expect(passes(authEventListQuerySchema, { ...period, type: 'member@example.com' })).toBe(false);
    expect(passes(authEventListQuerySchema, { ...period, beforeId: ID })).toBe(false);
    const list = { events: [event], nextPage: { beforeTime: AT, beforeId: ID } };
    expect(authEventListResponseSchema.parse(list)).toEqual(list);
    for (const leak of [
      { userId: ID },
      { email: 'member@example.com' },
      { requestIpHash: 'v1:0a1b2c3d' },
      { emailHashPrefix: 'a'.repeat(64) },
    ]) {
      expect(
        passes(authEventListResponseSchema, { ...list, events: [{ ...event, ...leak }] }),
        Object.keys(leak)[0],
      ).toBe(false);
    }
  });
});

describe('sign-up funnel contract', () => {
  it('reads seven or thirty days, seven by default', () => {
    expect(signupFunnelQuerySchema.parse({})).toEqual({ days: 7 });
    expect(signupFunnelQuerySchema.parse({ days: '30' })).toEqual({ days: 30 });
    expect(passes(signupFunnelQuerySchema, { days: '90' })).toBe(false);
  });

  it('has no step with more members than signed up', () => {
    expect(signupFunnelResponseSchema.parse(funnel)).toEqual(funnel);
    for (const step of ['emailVerifiedCount', 'firstLoginCount']) {
      expect(issuePaths(signupFunnelResponseSchema, { ...funnel, [step]: 11 }), step).toEqual([
        'signedUpCount',
      ]);
    }
    expect(passes(signupFunnelResponseSchema, { ...funnel, userIds: [ID] })).toBe(false);
  });
});
