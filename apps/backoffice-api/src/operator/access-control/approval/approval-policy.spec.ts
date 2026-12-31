import { AdminRole } from '@repo/database/enums';
import { backofficeRoleSchema, type BackofficeRole } from '@repo/shared/backoffice';
import { describe, expect, it } from 'vitest';
import {
  adminRoleOf,
  approvalContentDigest,
  decideApproval,
  shownStatus,
} from './approval-policy.js';

describe('approval decision policy (OA-R9)', () => {
  it('allows a decision by an account other than the requester', () => {
    expect(
      decideApproval({
        decision: 'approve',
        requesterId: 'a',
        deciderId: 'b',
        activeApproverIds: ['a', 'b'],
        reason: undefined,
      }),
    ).toEqual({ allowed: true, selfApproved: false });
  });

  it('allows a self approval only for the sole approver, with a reason, and marks it', () => {
    expect(
      decideApproval({
        decision: 'approve',
        requesterId: 'a',
        deciderId: 'a',
        activeApproverIds: ['a'],
        reason: 'first operator',
      }),
    ).toEqual({ allowed: true, selfApproved: true });
    expect(
      decideApproval({
        decision: 'approve',
        requesterId: 'a',
        deciderId: 'a',
        activeApproverIds: ['a'],
        reason: undefined,
      }),
    ).toEqual({ allowed: false, reason: 'reason_required' });
  });

  it('refuses a self approval once a second approver exists', () => {
    expect(
      decideApproval({
        decision: 'approve',
        requesterId: 'a',
        deciderId: 'a',
        activeApproverIds: ['a', 'b'],
        reason: 'first operator',
      }),
    ).toEqual({ allowed: false, reason: 'separation_of_duties' });
  });

  it('never lets the requester reject their own request', () => {
    expect(
      decideApproval({
        decision: 'reject',
        requesterId: 'a',
        deciderId: 'a',
        activeApproverIds: ['a'],
        reason: 'changed my mind',
      }),
    ).toEqual({ allowed: false, reason: 'separation_of_duties' });
  });

  it('binds the digest to the kind, the target and the role', () => {
    const base = { kind: 'ROLE_GRANT', targetAccountId: 'x', targetRole: 'AUDITOR' } as const;
    expect(approvalContentDigest(base)).toMatch(/^[a-f0-9]{64}$/u);
    expect(approvalContentDigest(base)).toBe(approvalContentDigest({ ...base }));
    expect(approvalContentDigest({ ...base, kind: 'ROLE_REVOKE' })).not.toBe(
      approvalContentDigest(base),
    );
    expect(approvalContentDigest({ ...base, targetRole: 'OWNER' })).not.toBe(
      approvalContentDigest(base),
    );
    expect(approvalContentDigest({ ...base, targetAccountId: 'y' })).not.toBe(
      approvalContentDigest(base),
    );
  });
});

describe('database role of a requested shared role', () => {
  const databaseRoles: readonly string[] = Object.values(AdminRole);

  it.each(backofficeRoleSchema.options)('gives %s only when the database has that role', (role) => {
    expect(adminRoleOf(role)).toBe(databaseRoles.includes(role) ? role : undefined);
  });

  it('gives nothing for a value outside both role enums', () => {
    expect(adminRoleOf('NOT_A_ROLE' as BackofficeRole)).toBeUndefined();
  });

  it('keeps every database role inside the shared role enum', () => {
    // The shared enum widens first: a database role the contract lacks would break the role catalog
    // parse in the backoffice Web.
    const shared: readonly string[] = backofficeRoleSchema.options;
    expect(databaseRoles.filter((role) => !shared.includes(role))).toEqual([]);
  });
});

describe('status of a request as of now', () => {
  const now = new Date('2027-01-01T00:00:00.000Z');
  const at = (status: string, offsetMs: number) =>
    shownStatus({ status, expiresAt: new Date(now.getTime() + offsetMs) }, now);

  it('calls a pending request expired from the moment its time has passed', () => {
    expect(at('PENDING', 1)).toBe('PENDING');
    expect(at('PENDING', 0)).toBe('EXPIRED');
    expect(at('PENDING', -1)).toBe('EXPIRED');
  });

  it('keeps the status a closed request got, whatever its time', () => {
    for (const status of ['APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED']) {
      expect(at(status, -1)).toBe(status);
    }
  });
});
