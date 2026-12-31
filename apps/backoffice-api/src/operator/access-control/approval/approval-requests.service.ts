import type { Prisma } from '@repo/database/client';
import type {
  AccessRequestApproveRequest,
  AccessRequestCreateRequest,
  AccessRequestListQuery,
  AccessRequestRejectRequest,
} from '@repo/shared/backoffice';
import type { AdminSessionService } from '../../admin-identity/session/admin-session.service.js';
import { adminActor, type AdminAuditWriter } from '../../audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import { nextPageAfter, pageCursor } from '#platform/http/keyset-page.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { addMs, type Clock } from '#platform/time/clock.js';
import { ROLE_CHANGE_APPROVER_ROLES } from '../permissions.js';
import type { RoleAssignmentStore } from '../roles/role-assignment.store.js';
import {
  APPROVAL_REQUEST_TTL_MS,
  adminRoleOf,
  approvalContentDigest,
  shownStatus,
} from './approval-policy.js';
import {
  ApprovalRequestFlow,
  effectiveStatusFilter,
  type ApprovalRequestCall,
} from './approval-request-flow.js';

const REQUEST_SELECT = {
  id: true,
  kind: true,
  status: true,
  contentDigest: true,
  targetAccountId: true,
  targetRole: true,
  requestedByAccountId: true,
  requestReason: true,
  expiresAt: true,
  decidedByAccountId: true,
  closedAt: true,
  decisionReason: true,
  selfApproved: true,
  createdAt: true,
} as const;

type RequestRow = Prisma.AdminApprovalRequestGetPayload<{ select: typeof REQUEST_SELECT }>;

function serializeRequest(row: RequestRow) {
  return {
    ...row,
    expiresAt: row.expiresAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * The role request path reads and decides role grants and revokes only; legal publish and withdraw
 * requests share the table but have their own path (legal module), and the shared role request
 * schema the BFF parses names only these two kinds.
 */
const ROLE_REQUEST_KINDS: Prisma.EnumAdminApprovalRequestKindFilter = {
  in: ['ROLE_GRANT', 'ROLE_REVOKE'],
};

/**
 * Role grant and revoke requests (OA-R9). Every change after the first owner goes through
 * one request and a decision by another account, except the single-approver case. How a request
 * leaves PENDING is the shared flow; what an approval changes is here.
 */
export class ApprovalRequestsService {
  private readonly flow: ApprovalRequestFlow<RequestRow>;

  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly roles: RoleAssignmentStore,
    private readonly sessions: AdminSessionService,
    private readonly metrics: BackofficeMetrics,
    private readonly clock: Clock,
  ) {
    this.flow = new ApprovalRequestFlow(prisma, audit, {
      find: findRoleRequest,
      closeExpired: async (approvalRequestId, now) => {
        await prisma.adminApprovalRequest.updateMany({
          where: {
            id: approvalRequestId,
            kind: ROLE_REQUEST_KINDS,
            status: 'PENDING',
            expiresAt: { lte: now },
          },
          data: { status: 'EXPIRED', closedAt: now },
        });
      },
    });
  }

  /**
   * Newest first, a keyset page at a time. A pending request past its expiry is closed only when
   * someone tries to decide or cancel it, so the list shows it as EXPIRED and filters it that way.
   */
  async list(query: AccessRequestListQuery) {
    const now = this.clock.now();
    const cursor = pageCursor(query);
    const rows = await this.prisma.adminApprovalRequest.findMany({
      where: {
        kind: ROLE_REQUEST_KINDS,
        AND: [
          effectiveStatusFilter(query.status, now),
          cursor
            ? {
                createdAt: { lte: cursor.time },
                OR: [
                  { createdAt: { lt: cursor.time } },
                  { createdAt: cursor.time, id: { lt: cursor.id } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
      select: REQUEST_SELECT,
    });
    return {
      requests: rows.map((row) => serializeRequest({ ...row, status: shownStatus(row, now) })),
      nextPage: nextPageAfter(rows, query.limit, (row) => row.createdAt),
    };
  }

  async create(session: AdminRequestSession, input: AccessRequestCreateRequest, requestId: string) {
    const targetRole = adminRoleOf(input.targetRole);
    if (!targetRole) {
      throw new BackofficeApiError('invalid_request', 'the role cannot be assigned');
    }
    const now = this.clock.now();
    const contentDigest = approvalContentDigest({
      kind: input.kind,
      targetAccountId: input.targetAccountId,
      targetRole,
    });
    const row = await this.prisma.serializable(async (tx) => {
      const target = await tx.adminAccount.findUnique({
        where: { id: input.targetAccountId },
        select: { status: true },
      });
      if (!target || target.status !== 'ACTIVE') {
        throw new BackofficeApiError('not_found');
      }
      const held = (await this.roles.activeRoles(tx, input.targetAccountId)).includes(targetRole);
      if ((input.kind === 'ROLE_GRANT') === held) {
        throw new BackofficeApiError('conflict', 'the target already has (or lacks) that role');
      }
      const duplicate = await tx.adminApprovalRequest.findFirst({
        where: {
          kind: ROLE_REQUEST_KINDS,
          status: 'PENDING',
          contentDigest,
          expiresAt: { gt: now },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new BackofficeApiError('conflict', 'the same request is already pending');
      }
      const created = await tx.adminApprovalRequest.create({
        data: {
          kind: input.kind,
          contentDigest,
          targetAccountId: input.targetAccountId,
          targetRole,
          requestedByAccountId: session.accountId,
          requestReason: input.reason ?? null,
          expiresAt: addMs(now, APPROVAL_REQUEST_TTL_MS),
        },
        select: REQUEST_SELECT,
      });
      await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: 'ACCESS_REQUEST_CREATE',
        targetType: 'ADMIN_APPROVAL_REQUEST',
        targetId: created.id,
        approvalRequestId: created.id,
        result: 'SUCCEEDED',
        reason: input.reason ?? null,
        metadata: { kind: input.kind, role: targetRole, accountId: input.targetAccountId },
      });
      return created;
    });
    return serializeRequest(row);
  }

  async approve(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
    input: AccessRequestApproveRequest,
  ) {
    const call = { session, requestId, approvalRequestId, now: this.clock.now() };
    const { request, selfApproved, done } = await this.flow.approve(call, input, {
      approvers: (tx) => this.roles.activeRoleChangeApprovers(tx),
      prepare: async (tx, request, approverIds) => {
        const targetAccountId = request.targetAccountId!;
        const target = await tx.adminAccount.findUnique({
          where: { id: targetAccountId },
          select: { status: true },
        });
        if (!target || target.status !== 'ACTIVE') {
          throw new BackofficeApiError('conflict', 'the target account is not active');
        }
        if (
          request.kind === 'ROLE_REVOKE' &&
          ROLE_CHANGE_APPROVER_ROLES.includes(request.targetRole!) &&
          approverIds.length === 1 &&
          approverIds[0] === targetAccountId
        ) {
          // Revoking the last approver's role would leave no one to decide role changes.
          throw new BackofficeApiError('conflict', 'the last approver role cannot be revoked');
        }
      },
      carryOut: async (tx, request) => ({
        audit: { action: 'ACCESS_REQUEST_APPROVE' },
        done: await this.changeRole(tx, request, call),
      }),
    });
    this.metrics.securityEvent(done);
    if (selfApproved) {
      this.metrics.securityEvent('self_approval');
    }
    return serializeRequest(request);
  }

  async reject(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
    input: AccessRequestRejectRequest,
  ) {
    const call = { session, requestId, approvalRequestId, now: this.clock.now() };
    const { request } = await this.flow.reject(call, input, () => ({
      audit: { action: 'ACCESS_REQUEST_REJECT' },
      done: null,
    }));
    return serializeRequest(request);
  }

  async cancel(session: AdminRequestSession, requestId: string, approvalRequestId: string) {
    const call = { session, requestId, approvalRequestId, now: this.clock.now() };
    const { request } = await this.flow.cancel(call, {
      carryOut: () => ({ audit: { action: 'ACCESS_REQUEST_CANCEL' }, done: null }),
    });
    return serializeRequest(request);
  }

  /** Grants or revokes the approved role with its own audit row and names the metric event of the change. */
  private async changeRole(
    tx: BackofficeTransaction,
    request: RequestRow,
    { session, requestId, now }: ApprovalRequestCall,
  ): Promise<'role_granted' | 'role_revoked'> {
    const accountId = request.targetAccountId!;
    const role = request.targetRole!;
    const change = { accountId, role, approvalRequestId: request.id, now };
    const granted = request.kind === 'ROLE_GRANT';
    const assignmentId = granted
      ? await this.roles.grant(tx, change)
      : await this.roles.revoke(tx, change);
    if (!assignmentId) {
      throw new BackofficeApiError('conflict', 'the target no longer holds that role');
    }
    if (!granted) {
      // Revoking a role ends the target's sessions at once (OA-R3).
      await this.sessions.revokeAllForAccount(tx, accountId, 'ROLE_REVOKED', now);
    }
    await this.audit.record(tx, {
      ...adminActor({ ...session, requestId }),
      action: granted ? 'ROLE_GRANT' : 'ROLE_REVOKE',
      targetType: 'ADMIN_ROLE_ASSIGNMENT',
      targetId: assignmentId,
      approvalRequestId: request.id,
      result: 'SUCCEEDED',
      metadata: { role, accountId },
    });
    return granted ? 'role_granted' : 'role_revoked';
  }
}

async function findRoleRequest(
  tx: BackofficeTransaction,
  approvalRequestId: string,
): Promise<RequestRow> {
  const request = await tx.adminApprovalRequest.findFirst({
    where: { id: approvalRequestId, kind: ROLE_REQUEST_KINDS },
    select: REQUEST_SELECT,
  });
  if (!request) {
    throw new BackofficeApiError('not_found');
  }
  return request;
}
