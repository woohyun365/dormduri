import { describe, expect, it } from 'vitest';
import { mapWithdrawalRefusal } from './withdrawalRefusal';

const now = new Date('2026-12-31T03:00:00.000Z');

describe('mapWithdrawalRefusal', () => {
  it.each([
    [{ status: 400, code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' }, { kind: 'wrongPassword' }],
    [{ status: 409, code: 'ACCOUNT_WITHDRAWAL_NOT_RESTRICTED' }, { kind: 'notRestricted' }],
    [
      { status: 429, code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-12-31T04:00:00.000Z' },
      { kind: 'limited', retryAt: '2026-12-31T04:00:00.000Z' },
    ],
    [
      { status: 429, code: 'AUTH_ACCOUNT_PASSWORD_THROTTLED', retryAfterSeconds: 90 },
      { kind: 'limited', retryAt: '2026-12-31T03:01:30.000Z' },
    ],
    [{ status: 429 }, { kind: 'failed' }],
    [{ status: 429, retryAt: 'soon' }, { kind: 'failed' }],
    [{ status: 500, code: 'INTERNAL', retryAfterSeconds: 90 }, { kind: 'failed' }],
  ])('%j is %j', (refusal, failure) => {
    expect(mapWithdrawalRefusal(refusal, now)).toEqual(failure);
  });
});
