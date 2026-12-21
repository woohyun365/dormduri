import { lockAdminAccountRow } from '@repo/database/sql';
import type { PasswordChangeRequest, PasswordResetCompleteRequest } from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '../../audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../../platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '../../platform/http/api-error.js';
import type { AdminRequestSession } from '../../platform/http/request-context.js';
import type { BackofficeMetrics } from '../../platform/observability/backoffice-metrics.js';
import type { Clock } from '../../platform/time/clock.js';
import type { PasswordHasher } from '../crypto/password-hasher.js';
import type { AdminSessionService } from '../session/admin-session.service.js';
import {
  issuePasswordReset,
  PASSWORD_RESET_TTL_MS,
  passwordResetCodeHash,
  revokePendingPasswordResets,
  type IssuedPasswordReset,
} from './password-reset.js';

/**
 * Operator password change and reset (OA-R13). A new password never logs anyone in: the next login
 * still needs a passkey, or a re-registration factor for a recovery-scope session (OA-R2).
 *
 * A new password is stored under the account row lock that login attempts take, so an old-password
 * login either finishes first and is ended here, or reads the new hash. The same lock and the
 * serializable issue keep a password hash or a usable code from a deactivated account (OA-R6).
 */
export class AdminPasswordService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly sessions: AdminSessionService,
    private readonly passwords: PasswordHasher,
    private readonly metrics: BackofficeMetrics,
    private readonly clock: Clock,
  ) {}

  /** The operator's own password; the route asks for a recent passkey re-authentication (OA-R4). */
  async changeOwn(
    session: AdminRequestSession,
    input: PasswordChangeRequest,
    requestId: string,
  ): Promise<void> {
    const passwordHash = await this.passwords.hash(input.newPassword);
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const active = await this.lockActiveAccount(tx, session.accountId);
      const current = await tx.adminSession.findFirst({
        where: { id: session.sessionId, revokedAt: null },
        select: { id: true },
      });
      if (!active || !current) {
        throw new BackofficeApiError('session_required');
      }
      await this.replacePassword(tx, session.accountId, passwordHash, now);
      await this.sessions.revokeOthersForAccount(
        tx,
        session.accountId,
        session.sessionId,
        'PASSWORD_CHANGED',
        now,
      );
      await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: 'PASSWORD_CHANGE',
        targetType: 'ADMIN_ACCOUNT',
        targetId: session.accountId,
        result: 'SUCCEEDED',
      });
    });
  }

  /** An owner issues a code for another active operator; the code is in this answer only. */
  async issueReset(
    session: AdminRequestSession,
    accountId: string,
    requestId: string,
  ): Promise<IssuedPasswordReset> {
    if (accountId === session.accountId) {
      throw new BackofficeApiError('conflict', 'an owner changes their own password instead');
    }
    const now = this.clock.now();
    const issued = await this.prisma.serializable(async (tx) => {
      const target = await tx.adminAccount.findFirst({
        where: { id: accountId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!target) {
        throw new BackofficeApiError('not_found');
      }
      const reset = await issuePasswordReset(tx, {
        accountId,
        issuedByAccountId: session.accountId,
        now,
      });
      await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: 'PASSWORD_RESET_ISSUE',
        targetType: 'ADMIN_ACCOUNT',
        targetId: accountId,
        result: 'SUCCEEDED',
        metadata: { resetId: reset.resetId, expiresInMinutes: PASSWORD_RESET_TTL_MS / 60_000 },
      });
      return reset;
    });
    this.metrics.securityEvent('password_reset_issued');
    return issued;
  }

  /** The code alone names the account. An unknown, used, expired or revoked code answers the same way. */
  async completeReset(input: PasswordResetCompleteRequest, requestId: string): Promise<void> {
    const now = this.clock.now();
    const usable = {
      codeHash: passwordResetCodeHash(input.code),
      usedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
      account: { status: 'ACTIVE' },
    } as const;
    const reset = await this.prisma.adminPasswordReset.findFirst({
      where: usable,
      select: { id: true, accountId: true },
    });
    if (!reset) {
      throw new BackofficeApiError('authentication_failed');
    }
    const { id: resetId, accountId } = reset;
    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      const active = await this.lockActiveAccount(tx, accountId);
      const consumed = await tx.adminPasswordReset.updateMany({
        where: usable,
        data: { usedAt: now },
      });
      if (!active || consumed.count !== 1) {
        throw new BackofficeApiError('authentication_failed');
      }
      await this.replacePassword(tx, accountId, passwordHash, now);
      await this.sessions.revokeAllForAccount(tx, accountId, 'PASSWORD_RESET', now);
      await this.audit.record(tx, {
        actorType: 'ADMIN',
        actorAccountId: accountId,
        accessPath: 'SSM_PORT_FORWARD',
        requestId,
        action: 'PASSWORD_RESET_COMPLETE',
        targetType: 'ADMIN_ACCOUNT',
        targetId: accountId,
        result: 'SUCCEEDED',
        metadata: { resetId },
      });
    });
  }

  /**
   * Takes the row lock first. The transaction stays READ COMMITTED: a serializable snapshot would be
   * taken before the wait, and the writes after it would miss a login that committed meanwhile.
   */
  private async lockActiveAccount(tx: BackofficeTransaction, accountId: string): Promise<boolean> {
    const [account] = await tx.$queryRawTyped(lockAdminAccountRow(accountId));
    return account?.status === 'ACTIVE';
  }

  /**
   * The hash row is replaced, not updated: backoffice_runtime has no UPDATE on it. A login that
   * passed the password step with the old password ends here too, before its second factor, and so
   * does a reset code that is still pending: it would replace the password just chosen.
   */
  private async replacePassword(
    tx: BackofficeTransaction,
    accountId: string,
    passwordHash: string,
    now: Date,
  ): Promise<void> {
    await tx.adminPasswordCredential.deleteMany({ where: { accountId } });
    await tx.adminPasswordCredential.create({ data: { accountId, passwordHash } });
    await revokePendingPasswordResets(tx, accountId, now);
    await tx.adminWebAuthnChallenge.updateMany({
      where: { accountId, purpose: 'AUTHENTICATION', usedAt: null },
      data: { usedAt: now },
    });
  }
}
