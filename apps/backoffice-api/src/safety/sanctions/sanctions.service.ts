import type { AdminAuditTargetType } from '@repo/database/enums';
import { readMemberStanding } from '@repo/account-data-access';
import { requestMemberWithdrawal } from '@repo/safety-data-access';
import type {
  BackofficeEarlierAccountsResponse,
  BackofficeUserSanctionsResponse,
  BackofficeViewPurpose,
  DirectSanctionRequest,
  MeasureCloseRequest,
  MeasureCommandResponse,
  NewMeasure,
  NicknameEnforceRequest,
  NicknameEnforceResponse,
  RestrictedWithdrawalRequest,
  RestrictedWithdrawalState,
  SanctionReplaceRequest,
} from '@repo/shared/backoffice';
import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import {
  judgeWithdrawalRequest,
  moveOpenSupportTickets,
  readOpenSupportTickets,
  type OpenSupportTicket,
} from '@repo/support-data-access';
import { isRecentlyReauthenticated } from '#operator/admin-identity/session/session-policy.js';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditMetadata,
} from '#operator/audit/admin-audit-writer.js';
import type { TargetViewAudit } from '#operator/audit/target-view-audit.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { Clock } from '#platform/time/clock.js';
import { readEarlierAccountRecord } from './earlier-accounts.js';
import { readCommandResult, readMemberMeasures } from './member-measures.js';
import { notifyMembers, type MemberSignals } from './member-notices.js';
import { refuseMeasure } from './measure-refusal.js';
import {
  applyContentRestoration,
  applyDirectSanction,
  applyNicknameEnforcement,
  applySanctionReplacement,
  applySanctionRevocation,
  type MeasureContext,
  type MeasureResult,
} from './sanction-commands.js';
import { restrictsAccount } from './sanction-steps.js';

/** Who asks and what the audit row says of it. */
interface AuditedCommand {
  readonly session: AdminRequestSession;
  readonly requestId: string;
  readonly action:
    | 'SANCTION_IMPOSE'
    | 'SANCTION_REVOKE'
    | 'SANCTION_REPLACE'
    | 'CONTENT_MEASURE_RESTORE'
    | 'USER_WITHDRAWAL_REQUEST'
    | 'USER_NICKNAME_ENFORCE';
  readonly targetType: Extract<
    AdminAuditTargetType,
    'USER_ACCOUNT' | 'SANCTION' | 'CONTENT_MEASURE'
  >;
  readonly targetId: string;
  readonly metadata?: AuditMetadata;
  readonly reason?: string;
}

/**
 * Measures without a report decision (README §16): one member's record of them, a measure taken, revoked, replaced or a
 * text restored, a nickname replaced or put back, and the withdrawal a restricted member asked for. A command appends its
 * audit row and does everything else in one Serializable transaction, so of two operators on the same measure one gets
 * `conflict` and writes nothing.
 */
export class SanctionsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly targetViews: TargetViewAudit,
    private readonly clock: Clock,
    private readonly signals: MemberSignals,
  ) {}

  /** The member's record; the read is recorded in its transaction (operator-access.md OA-R12). */
  memberMeasures(
    session: AdminRequestSession,
    userId: string,
    purpose: BackofficeViewPurpose,
    requestId: string,
  ): Promise<BackofficeUserSanctionsResponse> {
    return this.targetViews.open(this.prisma, async (tx, recordView) => {
      const now = await transactionNow(tx);
      const member = await readMemberStanding(tx, userId, now);
      if (!member) throw new BackofficeApiError('not_found');
      const record = await readMemberMeasures(tx, userId, member, now);
      await recordView({
        actor: { ...session, requestId },
        targetType: 'USER_ACCOUNT',
        targetId: userId,
        purpose,
      });
      return record;
    });
  }

  /**
   * What the accounts the member had before add to the next step. The read is recorded in its transaction for the member
   * and for every account the answer names (operator-access.md OA-R12).
   */
  earlierAccounts(
    session: AdminRequestSession,
    userId: string,
    purpose: BackofficeViewPurpose,
    requestId: string,
  ): Promise<BackofficeEarlierAccountsResponse> {
    return this.targetViews.open(this.prisma, async (tx, recordView) => {
      const now = await transactionNow(tx);
      if (!(await readMemberStanding(tx, userId, now))) throw new BackofficeApiError('not_found');
      const record = await readEarlierAccountRecord(tx, userId, now);
      for (const targetId of [userId, ...record.accounts.map((account) => account.userId)]) {
        await recordView({
          actor: { ...session, requestId },
          targetType: 'USER_ACCOUNT',
          targetId,
          purpose,
        });
      }
      return record;
    });
  }

  /** A suspension and a permanent ban ask for a passkey re-authentication; the other measures do not. */
  async impose(
    session: AdminRequestSession,
    request: DirectSanctionRequest,
    requestId: string,
  ): Promise<MeasureCommandResponse> {
    const { userId, measure } = request;
    if (
      restrictsAccount(measure) &&
      !isRecentlyReauthenticated(session.reauthenticatedAt, this.clock.now())
    ) {
      throw new BackofficeApiError('reauthentication_required');
    }
    return this.runMeasure(
      {
        session,
        requestId,
        action: 'SANCTION_IMPOSE',
        targetType: 'USER_ACCOUNT',
        targetId: userId,
        metadata: measureMetadata(measure),
      },
      (tx, context) => applyDirectSanction(tx, request, context),
    );
  }

  revoke(
    session: AdminRequestSession,
    sanctionId: string,
    { reason }: MeasureCloseRequest,
    requestId: string,
  ): Promise<MeasureCommandResponse> {
    return this.runMeasure(
      {
        session,
        requestId,
        action: 'SANCTION_REVOKE',
        targetType: 'SANCTION',
        targetId: sanctionId,
      },
      (tx, context) => applySanctionRevocation(tx, { sanctionId, reason }, context),
    );
  }

  replace(
    session: AdminRequestSession,
    sanctionId: string,
    { reason, measure }: SanctionReplaceRequest,
    requestId: string,
  ): Promise<MeasureCommandResponse> {
    return this.runMeasure(
      {
        session,
        requestId,
        action: 'SANCTION_REPLACE',
        targetType: 'SANCTION',
        targetId: sanctionId,
        metadata: measureMetadata(measure),
      },
      (tx, context) => applySanctionReplacement(tx, { sanctionId, reason, measure }, context),
    );
  }

  restore(
    session: AdminRequestSession,
    measureId: string,
    { reason }: MeasureCloseRequest,
    requestId: string,
  ): Promise<MeasureCommandResponse> {
    return this.runMeasure(
      {
        session,
        requestId,
        action: 'CONTENT_MEASURE_RESTORE',
        targetType: 'CONTENT_MEASURE',
        targetId: measureId,
      },
      (tx, context) => applyContentRestoration(tx, { measureId, reason }, context),
    );
  }

  /** Replaces the nickname the operator judged with a temporary one (docs/policies/community-safety.md). */
  enforceNickname(
    session: AdminRequestSession,
    userId: string,
    request: NicknameEnforceRequest,
    requestId: string,
  ): Promise<NicknameEnforceResponse> {
    const { reason, category } = request;
    return this.run(
      {
        session,
        requestId,
        action: 'USER_NICKNAME_ENFORCE',
        targetType: 'USER_ACCOUNT',
        targetId: userId,
        metadata: { reason, category },
      },
      async (tx, context) => {
        const { now } = context;
        const { outboxChannel } = this.signals;
        const enforced = await applyNicknameEnforcement(tx, { ...request, userId }, context);
        await notifyMembers(tx, enforced.notices, { now, outboxChannel });
        return {
          temporaryNickname: enforced.temporaryNickname,
          contentMeasureId: enforced.measureId,
          enforcedAt: now.toISOString(),
        };
      },
    );
  }

  /**
   * Asks the user API to withdraw a restricted member who asked for it (incident-enforcement.md IE-R8): in a ticket sent
   * signed in, which must be the member's open withdrawal request, or by mail, whose address must be the account's
   * school email and is compared and kept nowhere. Why the operator ran it stays on the audit row only, because the
   * request goes once it is done.
   */
  requestWithdrawal(
    session: AdminRequestSession,
    userId: string,
    asked: RestrictedWithdrawalRequest,
    requestId: string,
  ): Promise<RestrictedWithdrawalState> {
    return this.run(
      {
        session,
        requestId,
        action: 'USER_WITHDRAWAL_REQUEST',
        targetType: 'USER_ACCOUNT',
        targetId: userId,
        reason: asked.reason,
      },
      async (tx, { operatorAuditEventId, now }) => {
        const member = await readMemberStanding(tx, userId, now);
        if (!member) throw new BackofficeApiError('not_found');
        const requests = await readOpenSupportTickets(tx, {
          requesterUserId: userId,
          category: 'PRIVACY_REQUEST',
          relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
        });
        const waiting = await tx.safetyRetentionRequest.count({
          where: { kind: 'ACCOUNT_DELETION', targetUserId: userId, skippedAt: null },
        });
        const verdict = judgeWithdrawalRequest({
          ...groundOf(asked, requests, member),
          run: waiting > 0 ? 'WAITING' : 'NONE',
        });
        if (!member.restricted || member.synthetic || verdict !== 'ALLOWED') {
          throw new BackofficeApiError(
            'conflict',
            'only a restricted member is withdrawn, asked for in their open withdrawal request as the operator read it or from the school email of the account',
          );
        }
        // Every open request moves, whatever the member asked with: one the member takes back meanwhile is not closed.
        const requestedAt = await moveOpenSupportTickets(tx, requests, now);
        await requestMemberWithdrawal(tx, {
          targetUserId: userId,
          operatorAuditEventId,
          now: requestedAt,
        });
        return { requestedAt: requestedAt.toISOString(), skipped: null };
      },
    );
  }

  private runMeasure(
    command: AuditedCommand,
    apply: (tx: BackofficeTransaction, context: MeasureContext) => Promise<MeasureResult>,
  ): Promise<MeasureCommandResponse> {
    return this.run(command, async (tx, context) => {
      const { now } = context;
      const { outboxChannel } = this.signals;
      const result = await apply(tx, context);
      await notifyMembers(tx, result.notices, { now, outboxChannel });
      const member = await readMemberStanding(tx, result.targetUserId, now);
      return readCommandResult(tx, result, member, now);
    });
  }

  private run<Result>(
    { session, requestId, ...record }: AuditedCommand,
    write: (tx: BackofficeTransaction, context: MeasureContext) => Promise<Result>,
  ): Promise<Result> {
    return this.prisma
      .serializable(async (tx) => {
        const now = await transactionNow(tx);
        const operatorAuditEventId = await this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          ...record,
          result: 'SUCCEEDED',
        });
        return write(tx, {
          operatorAuditEventId,
          now,
          sessionEndSignal: this.signals.sessionEnd,
        });
      })
      .catch(refuseMeasure);
  }
}

/** What the operator runs the withdrawal on: the request as they read it, or the address the member wrote from. */
function groundOf(
  asked: RestrictedWithdrawalRequest,
  requests: readonly OpenSupportTicket[],
  member: { ownsEmail(email: string): boolean },
) {
  if ('email' in asked) return { asked: member.ownsEmail(asked.email), movedSinceRead: false };
  const request = requests.find(({ id }) => id === asked.ticketId);
  return {
    asked: request !== undefined,
    movedSinceRead:
      request?.statusChangedAt.getTime() !== new Date(asked.expectedStatusChangedAt).getTime(),
  };
}

/** Fixed facts only: what the operator wrote stays on the measure (operator-access.md OA-R7). */
function measureMetadata({ kind, severity, reason }: NewMeasure): AuditMetadata {
  return { sanction: kind, severity, category: reason };
}
