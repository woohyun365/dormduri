import type { RoleAssignmentStore } from '../../access-control/roles/role-assignment.store.js';
import type { AdminAuditWriter } from '../../audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../../platform/database/backoffice-prisma.js';
import type { Clock } from '../../platform/time/clock.js';
import {
  issuePasswordReset,
  PASSWORD_RESET_TTL_MS,
  type IssuedPasswordReset,
} from '../password/password-reset.js';
import type { AdminSessionService } from '../session/admin-session.service.js';

export type OwnerRecoveryRefusal =
  'no_active_account' | 'not_an_owner' | 'last_owner' | 'another_owner_active';

export class OwnerRecoveryRefusedError extends Error {
  constructor(readonly reason: OwnerRecoveryRefusal) {
    super(`owner recovery refused: ${reason}`);
    this.name = 'OwnerRecoveryRefusedError';
  }
}

export interface OwnerRecoveryDeps {
  readonly prisma: BackofficeRuntimePrisma;
  readonly audit: AdminAuditWriter;
  readonly roles: RoleAssignmentStore;
  readonly clock: Clock;
}

async function activeAccountId(tx: BackofficeTransaction, email: string): Promise<string> {
  const account = await tx.adminAccount.findFirst({
    where: { email, status: 'ACTIVE' },
    select: { id: true },
  });
  if (!account) {
    throw new OwnerRecoveryRefusedError('no_active_account');
  }
  return account.id;
}

/**
 * The out-of-band `revoke-owner` command (operator-access.md OA-R14): ends one active owner's role
 * and sessions when that owner cannot or will not take part in the in-app request. Another active
 * owner must remain, so the command never leaves the backoffice without one.
 */
export async function revokeOwner(
  deps: OwnerRecoveryDeps & { readonly sessions: AdminSessionService },
  input: { email: string },
): Promise<void> {
  const now = deps.clock.now();
  await deps.prisma.serializable(async (tx) => {
    const accountId = await activeAccountId(tx, input.email);
    const owners = await deps.roles.activeApprovers(tx, ['OWNER']);
    if (!owners.includes(accountId)) {
      throw new OwnerRecoveryRefusedError('not_an_owner');
    }
    if (owners.length === 1) {
      throw new OwnerRecoveryRefusedError('last_owner');
    }
    const assignmentId = await deps.roles.revoke(tx, {
      accountId,
      role: 'OWNER',
      approvalRequestId: null,
      now,
    });
    await deps.sessions.revokeAllForAccount(tx, accountId, 'ROLE_REVOKED', now);
    await deps.audit.record(tx, {
      actorType: 'SYSTEM',
      action: 'OWNER_REVOKE',
      targetType: 'ADMIN_ACCOUNT',
      targetId: accountId,
      result: 'SUCCEEDED',
      metadata: { role: 'OWNER', assignmentId, source: 'out_of_band' },
    });
  });
}

/**
 * The out-of-band `issue-password-reset` command (OA-R14): a reset code for an active account when
 * no other active owner can issue one in the app.
 */
export async function issueOutOfBandPasswordReset(
  deps: OwnerRecoveryDeps,
  input: { email: string },
): Promise<IssuedPasswordReset> {
  const now = deps.clock.now();
  return deps.prisma.serializable(async (tx) => {
    const accountId = await activeAccountId(tx, input.email);
    const owners = await deps.roles.activeApprovers(tx, ['OWNER']);
    if (owners.some((ownerId) => ownerId !== accountId)) {
      throw new OwnerRecoveryRefusedError('another_owner_active');
    }
    const reset = await issuePasswordReset(tx, { accountId, issuedByAccountId: null, now });
    await deps.audit.record(tx, {
      actorType: 'SYSTEM',
      action: 'PASSWORD_RESET_ISSUE',
      targetType: 'ADMIN_ACCOUNT',
      targetId: accountId,
      result: 'SUCCEEDED',
      metadata: {
        resetId: reset.resetId,
        expiresInMinutes: PASSWORD_RESET_TTL_MS / 60_000,
        source: 'out_of_band',
      },
    });
    return reset;
  });
}
