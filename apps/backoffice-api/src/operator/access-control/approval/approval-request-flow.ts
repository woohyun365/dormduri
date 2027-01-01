import type { Prisma } from '@repo/database/client';
import type { AdminAuditAction, AdminAuditTargetType } from '@repo/database/enums';
import type { AccessRequestListQuery } from '@repo/shared/backoffice';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditMetadata,
} from '../../audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { decideApproval, shownStatus } from './approval-policy.js';

/**
 * The list filter that agrees with `shownStatus`: a request past its expiry is closed only when someone next acts on it,
 * so a list filters it as EXPIRED before that (README §4). Every request path uses it.
 */
export function effectiveStatusFilter(
  status: AccessRequestListQuery['status'],
  now: Date,
): Prisma.AdminApprovalRequestWhereInput {
  if (status === 'PENDING') {
    return { status: 'PENDING', expiresAt: { gt: now } };
  }
  if (status === 'EXPIRED') {
    return { OR: [{ status: 'EXPIRED' }, { status: 'PENDING', expiresAt: { lte: now } }] };
  }
  return status ? { status } : {};
}

/** The columns the flow judges by; a request path selects more of its own. */
export interface ApprovalRequestState {
  readonly id: string;
  readonly status: string;
  readonly contentDigest: string;
  readonly requestedByAccountId: string;
  readonly expiresAt: Date;
}

/** One request path: roles, legal documents or retained data. */
export interface ApprovalRequestPath<Row extends ApprovalRequestState> {
  /** Reads a request of this path; an id of another path is `not_found`. */
  find(tx: BackofficeTransaction, approvalRequestId: string): Promise<Row>;
  /** Closes the request as EXPIRED when its time has passed, with what an expiry of its kind also changes. */
  closeExpired(approvalRequestId: string, now: Date): Promise<void>;
}

/** Who acts on which request, and when. */
export interface ApprovalRequestCall {
  readonly session: AdminRequestSession;
  /** The id of the HTTP request, for the audit row. */
  readonly requestId: string;
  readonly approvalRequestId: string;
  readonly now: Date;
}

/** The audit row of the act. It names the request itself unless the kind names what the request is about. */
interface ActAudit {
  readonly action: AdminAuditAction;
  readonly target?: { readonly type: AdminAuditTargetType; readonly id: string };
  readonly metadata?: AuditMetadata;
}

/** What the kind did in the same transaction: the audit row to write and the values its caller needs afterwards. */
interface Act<Done> {
  readonly audit: ActAudit;
  readonly done: Done;
}

interface Closed<Row, Done> {
  /** The request read again after it was closed. */
  readonly request: Row;
  readonly auditEventId: string;
  readonly done: Done;
}

/**
 * How a waiting request leaves that state, once, whatever it asks for (operator-access.md OA-R9): an approval, a rejection
 * or the cancel of its requester. The flow closes an expired request first, reads the request, checks who acts on what,
 * writes the one conditional UPDATE and the audit row. What only one kind does is given to it as `carryOut`, which runs
 * after that UPDATE in the same transaction.
 */
export class ApprovalRequestFlow<Row extends ApprovalRequestState> {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly path: ApprovalRequestPath<Row>,
  ) {}

  async approve<Done>(
    call: ApprovalRequestCall,
    input: { readonly contentDigest: string; readonly reason?: string },
    kind: {
      /** The active accounts that may decide this request, counted now. */
      approvers(tx: BackofficeTransaction, request: Row): Promise<string[]>;
      /** What stands for the written reason of a sole approver, where the request already carries it. */
      soleApproverReason?(request: Row): string;
      /** Runs before the request is closed: locks what the approval changes, or refuses it when that cannot change. */
      prepare?(
        tx: BackofficeTransaction,
        request: Row,
        approverIds: readonly string[],
      ): void | Promise<void>;
      carryOut(
        tx: BackofficeTransaction,
        request: Row,
        selfApproved: boolean,
      ): Act<Done> | Promise<Act<Done>>;
    },
  ): Promise<Closed<Row, Done> & { readonly selfApproved: boolean }> {
    await this.path.closeExpired(call.approvalRequestId, call.now);
    return this.prisma.serializable(async (tx) => {
      const request = await this.findDecidable(tx, call, input.contentDigest);
      const approverIds = await kind.approvers(tx, request);
      const decision = decideApproval({
        decision: 'approve',
        requesterId: request.requestedByAccountId,
        deciderId: call.session.accountId,
        activeApproverIds: approverIds,
        reason: kind.soleApproverReason?.(request) ?? input.reason,
      });
      if (!decision.allowed) {
        throw new BackofficeApiError(
          decision.reason === 'reason_required' ? 'invalid_request' : 'permission_denied',
          decision.reason,
        );
      }
      const { selfApproved } = decision;
      await kind.prepare?.(tx, request, approverIds);
      await this.close(tx, request, {
        status: 'APPROVED',
        decidedByAccountId: call.session.accountId,
        closedAt: call.now,
        decisionReason: input.reason ?? null,
        selfApproved,
      });
      const act = await kind.carryOut(tx, request, selfApproved);
      return {
        ...(await this.record(tx, call, act, { selfApproved, reason: input.reason })),
        selfApproved,
      };
    });
  }

  async reject<Done>(
    call: ApprovalRequestCall,
    input: { readonly contentDigest: string; readonly reason: string },
    carryOut: (tx: BackofficeTransaction, request: Row) => Act<Done> | Promise<Act<Done>>,
  ): Promise<Closed<Row, Done>> {
    await this.path.closeExpired(call.approvalRequestId, call.now);
    return this.prisma.serializable(async (tx) => {
      const request = await this.findDecidable(tx, call, input.contentDigest);
      const decision = decideApproval({
        decision: 'reject',
        requesterId: request.requestedByAccountId,
        deciderId: call.session.accountId,
        activeApproverIds: [],
        reason: input.reason,
      });
      if (!decision.allowed) {
        throw new BackofficeApiError('permission_denied', decision.reason);
      }
      await this.close(tx, request, {
        status: 'REJECTED',
        decidedByAccountId: call.session.accountId,
        closedAt: call.now,
        decisionReason: input.reason,
      });
      return this.record(tx, call, await carryOut(tx, request), { reason: input.reason });
    });
  }

  /** Only the requester cancels, and only while the request waits: an expired one is closed as EXPIRED instead. */
  async cancel<Done>(
    call: ApprovalRequestCall,
    kind: {
      /** Refuses a requester who lacks what a request of this kind needs besides the route's permission. */
      permit?(request: Row): void;
      carryOut(tx: BackofficeTransaction, request: Row): Act<Done> | Promise<Act<Done>>;
    },
  ): Promise<Closed<Row, Done>> {
    await this.path.closeExpired(call.approvalRequestId, call.now);
    return this.prisma.$transaction(async (tx) => {
      const request = await this.path.find(tx, call.approvalRequestId);
      if (request.requestedByAccountId !== call.session.accountId) {
        throw new BackofficeApiError('permission_denied', 'only the requester cancels a request');
      }
      kind.permit?.(request);
      requireWaiting(request, call.now);
      await this.close(tx, request, { status: 'CANCELLED', closedAt: call.now });
      return this.record(tx, call, await kind.carryOut(tx, request), {});
    });
  }

  /** The request while it can still be decided on the content the decider saw. */
  private async findDecidable(
    tx: BackofficeTransaction,
    call: ApprovalRequestCall,
    contentDigest: string,
  ): Promise<Row> {
    const request = await this.path.find(tx, call.approvalRequestId);
    requireWaiting(request, call.now);
    if (request.contentDigest !== contentDigest) {
      throw new BackofficeApiError('conflict', 'the request content changed');
    }
    const requester = await tx.adminAccount.findUnique({
      where: { id: request.requestedByAccountId },
      select: { status: true },
    });
    if (requester?.status !== 'ACTIVE') {
      throw new BackofficeApiError('conflict', 'the requester is not active');
    }
    return request;
  }

  /** Leaves PENDING once: the UPDATE names that status and the digest, so of two acts at once one matches no row. */
  private async close(
    tx: BackofficeTransaction,
    request: Row,
    data: Prisma.AdminApprovalRequestUncheckedUpdateManyInput,
  ): Promise<void> {
    const closed = await tx.adminApprovalRequest.updateMany({
      where: { id: request.id, status: 'PENDING', contentDigest: request.contentDigest },
      data,
    });
    if (closed.count !== 1) {
      throw new BackofficeApiError('conflict', 'the request was already decided');
    }
  }

  private async record<Done>(
    tx: BackofficeTransaction,
    { session, requestId, approvalRequestId }: ApprovalRequestCall,
    { audit, done }: Act<Done>,
    decision: { readonly selfApproved?: boolean; readonly reason?: string },
  ): Promise<Closed<Row, Done>> {
    const target = audit.target ?? { type: 'ADMIN_APPROVAL_REQUEST', id: approvalRequestId };
    const auditEventId = await this.audit.record(tx, {
      ...adminActor({ ...session, requestId }),
      action: audit.action,
      targetType: target.type,
      targetId: target.id,
      approvalRequestId,
      result: 'SUCCEEDED',
      ...decision,
      metadata: audit.metadata,
    });
    return { request: await this.path.find(tx, approvalRequestId), auditEventId, done };
  }
}

function requireWaiting(request: ApprovalRequestState, now: Date): void {
  if (shownStatus(request, now) !== 'PENDING') {
    throw new BackofficeApiError('conflict', 'the request is closed or past its expiry');
  }
}
