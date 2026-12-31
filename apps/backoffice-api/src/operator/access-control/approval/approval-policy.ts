import { createHash } from 'node:crypto';
import { AdminRole } from '@repo/database/enums';
import type { AccessRequestKind, BackofficeRole } from '@repo/shared/backoffice';
import { DAY_MS } from '#platform/time/clock.js';

/** A request waits seven days for a decision, then expires (OA-R9). */
export const APPROVAL_REQUEST_TTL_MS = 7 * DAY_MS;

/**
 * The status a request has now. One past its expiry is closed in the database only when someone next acts on it, so lists
 * show it as EXPIRED before that, and nobody decides or cancels a request this does not call PENDING (README §4).
 */
export function shownStatus<Status extends string>(
  row: { readonly status: Status; readonly expiresAt: Date },
  now: Date,
): Status | 'EXPIRED' {
  return row.status === 'PENDING' && row.expiresAt.getTime() <= now.getTime()
    ? 'EXPIRED'
    : row.status;
}

const DATABASE_ROLES: ReadonlySet<string> = new Set(Object.values(AdminRole));

/**
 * The database role of a requested shared role. The shared role enum may list a role the database
 * does not have; that role, like any value outside both enums, has no database role and the request
 * is refused as invalid.
 */
export function adminRoleOf(role: BackofficeRole): AdminRole | undefined {
  return isDatabaseRole(role) ? role : undefined;
}

function isDatabaseRole(role: string): role is AdminRole {
  return DATABASE_ROLES.has(role);
}

/**
 * Digest of what the request changes. The decider sends the digest they saw, and the decision is a
 * conditional UPDATE on that digest and the pending status, so one request is decided once.
 */
export function approvalContentDigest(content: {
  kind: AccessRequestKind;
  targetAccountId: string;
  targetRole: AdminRole;
}): string {
  const canonical = JSON.stringify([content.kind, content.targetAccountId, content.targetRole]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export type DecisionOutcome =
  | { readonly allowed: true; readonly selfApproved: boolean }
  | { readonly allowed: false; readonly reason: 'separation_of_duties' | 'reason_required' };

/**
 * Separation of duties (operator-access.md OA-R9): the decider differs from the requester.
 * The one exception: when the requester is the only active account allowed to decide this kind,
 * they may approve their own request with a reason (the route already requires a passkey
 * re-authentication). The approvers are counted at decision time, so the exception ends as soon as
 * a second approver exists. A requester never rejects their own request; they cancel it.
 */
export function decideApproval(input: {
  decision: 'approve' | 'reject';
  requesterId: string;
  deciderId: string;
  activeApproverIds: readonly string[];
  reason: string | undefined;
}): DecisionOutcome {
  if (input.requesterId !== input.deciderId) {
    return { allowed: true, selfApproved: false };
  }
  if (input.decision === 'reject') {
    return { allowed: false, reason: 'separation_of_duties' };
  }
  const approvers = new Set(input.activeApproverIds);
  const soleApprover = approvers.size === 1 && approvers.has(input.deciderId);
  if (!soleApprover) {
    return { allowed: false, reason: 'separation_of_duties' };
  }
  if (!input.reason) {
    return { allowed: false, reason: 'reason_required' };
  }
  return { allowed: true, selfApproved: true };
}
