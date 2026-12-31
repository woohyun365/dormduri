import { describe, expect, it } from 'vitest';
import {
  backofficeEarlierAccountsResponseSchema,
  restrictedWithdrawalRequestSchema,
} from '@repo/shared/backoffice';

describe('backoffice restricted withdrawal contract', () => {
  const reason = 'asked on 24 December';
  const seen = { expectedStatusChangedAt: '2026-12-24T03:00:00.000Z' };

  it('takes the ticket or the address the member asked with, and trims it', () => {
    expect(
      restrictedWithdrawalRequestSchema.parse({ ticketId: ' ticket-1 ', ...seen, reason }),
    ).toEqual({ ticketId: 'ticket-1', ...seen, reason });
    expect(
      restrictedWithdrawalRequestSchema.parse({ email: ' member@school.test ', reason }),
    ).toEqual({ email: 'member@school.test', reason });
  });

  it.each([
    ['both', { ticketId: 'ticket-1', ...seen, email: 'member@school.test', reason }],
    ['neither', { reason }],
    ['a blank ticket', { ticketId: ' ', ...seen, reason }],
    ['a ticket without the state the operator read', { ticketId: 'ticket-1', reason }],
    ['no reason', { ticketId: 'ticket-1', ...seen }],
  ])('refuses %s', (_, request) => {
    expect(restrictedWithdrawalRequestSchema.safeParse(request).success).toBe(false);
  });
});

describe('backoffice earlier accounts contract', () => {
  const TIME = '2026-12-24T03:00:00.000Z';
  const sanction = {
    record: 'SANCTION',
    kind: 'WARNING',
    state: 'ENDED',
    startsAt: TIME,
    endsAt: null,
  };
  const contentMeasure = {
    record: 'CONTENT_MEASURE',
    targetType: 'NICKNAME',
    state: 'DELETED',
    startsAt: TIME,
    closedAt: TIME,
  };
  const account = { userId: 'user-1', withdrawnAt: TIME, measures: [sanction, contentMeasure] };
  const accepts = (value: unknown) =>
    backofficeEarlierAccountsResponseSchema.safeParse(value).success;
  const withMeasure = (measure: unknown) =>
    accepts({ accounts: [{ ...account, measures: [measure] }] });

  it('reads each account with the kind, state and times of its measures, or none', () => {
    expect(backofficeEarlierAccountsResponseSchema.parse({ accounts: [account] })).toEqual({
      accounts: [account],
    });
    expect(accepts({ accounts: [] })).toBe(true);
  });

  it('refuses an account without a measure and any other member data', () => {
    for (const changed of [
      { measures: [] },
      { email: 'member@school.test' },
      { nickname: '지우' },
    ]) {
      expect(accepts({ accounts: [{ ...account, ...changed }] })).toBe(false);
    }
    expect(accepts({ accounts: [account], total: 1 })).toBe(false);
  });

  it.each([
    ['the reason', { ...sanction, reason: 'SPAM_OR_AD' }],
    ['the severity', { ...sanction, severity: 'MINOR' }],
    ['the note', { ...sanction, basis: '글' }],
    ['the reason of a content measure', { ...contentMeasure, reason: 'SPAM_OR_AD' }],
    ['feedback, which is no step', { ...sanction, kind: 'FEEDBACK' }],
    ['a revoked sanction', { ...sanction, state: 'REVOKED' }],
    ['a replaced sanction', { ...sanction, state: 'REPLACED' }],
    ['a restored text', { ...contentMeasure, state: 'RESTORED' }],
  ])('refuses %s', (_, measure) => {
    expect(withMeasure(measure)).toBe(false);
  });
});
