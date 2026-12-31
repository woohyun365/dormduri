import type { Prisma } from '@repo/database/client';
import type {
  RetentionRequest,
  RetentionRequestApproveRequest,
  RetentionRequestCreate,
  RetentionRequestListQuery,
  RetentionRequestRejectRequest,
} from '@repo/shared/backoffice';
import { APPROVAL_REQUEST_TTL_MS } from '#operator/access-control/approval/approval-policy.js';
import {
  ApprovalRequestFlow,
  effectiveStatusFilter,
} from '#operator/access-control/approval/approval-request-flow.js';
import { RETENTION_APPROVER_ROLES } from '#operator/access-control/permissions.js';
import type { RoleAssignmentStore } from '#operator/access-control/roles/role-assignment.store.js';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import { nextPageAfter, pageCursor } from '#platform/http/keyset-page.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { addMs, type Clock } from '#platform/time/clock.js';
import type { DisclosureDenials } from './disclosure-denials.js';
import type { HoldExecutions } from './hold-executions.js';
import type { HoldRequestDrafts, RequestDraft } from './hold-request-drafts.js';
import { requireRetainedData, type RetainedDataAccess } from './retained-data-access.js';
import { OPENABLE_VAULT_TARGETS } from './retained-payloads.js';
import { OPENABLE_VAULT_OBJECT } from './retention-lookup.service.js';
import {
  countMetadata,
  databaseTargetType,
  DISCLOSURE_KIND,
  disclosureDigest,
  FACT_ACTIONS,
  HOLD_KINDS,
  isHoldKind,
  NO_FACTS,
  requestContent,
  requestFacts,
  RETENTION_KINDS,
  RETENTION_REQUEST_SELECT,
  serializeRetentionRequest,
  WAITING_HOLD_REQUEST,
  type DisclosureRequestCreate,
  type RequestFacts,
  type RetentionRequestRow,
  type VaultObjectCounts,
} from './retention-request-records.js';

/**
 * Requests to open retained data or to place, continue or release a hold, and their decisions (OA-R9, OA-R11). A request
 * carries codes, ids and an evidence document number only. How a request leaves PENDING is the shared approval flow; its
 * single-approver exception takes the evidence document number in place of a written reason. An approved hold request is carried out after the decision has committed.
 */
export class RetentionRequestsService {
  private readonly flow: ApprovalRequestFlow<RetentionRequestRow>;

  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly roles: RoleAssignmentStore,
    private readonly retained: RetainedDataAccess | null,
    private readonly denials: DisclosureDenials,
    private readonly holdDrafts: HoldRequestDrafts,
    private readonly holdExecutions: HoldExecutions,
    private readonly metrics: BackofficeMetrics,
    private readonly clock: Clock,
  ) {
    this.flow = new ApprovalRequestFlow(prisma, audit, {
      find: (tx, approvalRequestId) => this.find(tx, approvalRequestId),
      // Each closes the requests of its own kind, with the record of that kind.
      closeExpired: async (approvalRequestId) => {
        await denials.closeExpired(approvalRequestId);
        await holdExecutions.closeExpired(approvalRequestId);
      },
    });
  }

  async list(query: RetentionRequestListQuery) {
    const now = this.clock.now();
    const cursor = pageCursor(query);
    const rows = await this.prisma.adminApprovalRequest.findMany({
      where: {
        kind: { in: [...RETENTION_KINDS] },
        AND: [
          query.kind ? { kind: query.kind } : {},
          query.holds ? { kind: { in: [...HOLD_KINDS] } } : {},
          query.waiting ? WAITING_HOLD_REQUEST : {},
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
      select: RETENTION_REQUEST_SELECT,
    });
    const facts = await this.facts(rows.map((row) => row.id));
    return {
      requests: rows.map((row) =>
        serializeRetentionRequest(row, facts.get(row.id) ?? NO_FACTS, now),
      ),
      nextPage: nextPageAfter(rows, query.limit, (row) => row.createdAt),
    };
  }

  async detail(approvalRequestId: string): Promise<{ request: RetentionRequest }> {
    const row = await this.find(this.prisma, approvalRequestId);
    const facts = await this.facts([row.id]);
    return {
      request: serializeRetentionRequest(row, facts.get(row.id) ?? NO_FACTS, this.clock.now()),
    };
  }

  async create(session: AdminRequestSession, input: RetentionRequestCreate, requestId: string) {
    const now = this.clock.now();
    let draft: RequestDraft;
    if (input.kind === DISCLOSURE_KIND) {
      draft = await this.disclosureDraft(session, input);
    } else {
      requireHoldPermission(session);
      draft = await this.holdDrafts.draft(input, now);
    }
    const row = await this.prisma.serializable(async (tx) => {
      const same = {
        status: 'PENDING',
        expiresAt: { gt: now },
        contentDigest: draft.contentDigest,
      } satisfies Prisma.AdminApprovalRequestWhereInput;
      const waiting = await tx.adminApprovalRequest.findFirst({
        where: {
          kind: { in: [...RETENTION_KINDS] },
          OR: [same, ...(draft.conflict ? [draft.conflict] : [])],
        },
        select: { id: true },
      });
      if (waiting) {
        throw new BackofficeApiError('conflict', 'a request like this one is already open');
      }
      const created = await tx.adminApprovalRequest.create({
        data: {
          kind: input.kind,
          contentDigest: draft.contentDigest,
          evidenceDocumentNumber: input.evidenceDocumentNumber,
          ...draft.columns,
          requestedByAccountId: session.accountId,
          expiresAt: addMs(now, APPROVAL_REQUEST_TTL_MS),
        },
        select: RETENTION_REQUEST_SELECT,
      });
      await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: draft.action,
        targetType: 'ADMIN_APPROVAL_REQUEST',
        targetId: created.id,
        approvalRequestId: created.id,
        result: 'SUCCEEDED',
        metadata: draft.metadata,
      });
      return created;
    });
    return { request: serializeRetentionRequest(row, requestFacts(NO_FACTS, draft.metadata), now) };
  }

  private async disclosureDraft(
    session: AdminRequestSession,
    input: DisclosureRequestCreate,
  ): Promise<RequestDraft> {
    if (input.includeExport && !session.permissions.has('admin:restricted:retained-vault-export')) {
      throw new BackofficeApiError('permission_denied', 'an export needs its own permission');
    }
    const targetIds = [...input.target.ids].sort();
    const counts = await this.openableTargets(input.target.type, targetIds);
    return {
      contentDigest: disclosureDigest(input, counts),
      columns: {
        retentionTargetType: databaseTargetType(input.target.type),
        retentionTargetIds: targetIds,
        retentionAccessReason: input.reason,
        retentionIdentityItems: [...(input.identityItems ?? [])].sort(),
        retentionIncludeExport: input.includeExport,
      },
      action: 'RETENTION_DISCLOSURE_REQUEST',
      metadata: {
        accessReason: input.reason,
        evidenceDocumentNumber: input.evidenceDocumentNumber,
        targetType: input.target.type,
        targetCount: targetIds.length,
        includeExport: input.includeExport,
        ...countMetadata(counts),
      },
    };
  }

  async approve(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
    input: RetentionRequestApproveRequest,
  ) {
    const now = this.clock.now();
    const { request, selfApproved } = await this.flow.approve(
      { session, requestId, approvalRequestId, now },
      input,
      {
        approvers: (tx) => this.roles.activeApprovers(tx, RETENTION_APPROVER_ROLES),
        soleApproverReason: (request) => requestContent(request).evidenceDocumentNumber,
        prepare: (_tx, { retentionHoldUntil }) => {
          // The end was ahead when the request was made; one that came while it waited would keep nothing.
          if (retentionHoldUntil !== null && retentionHoldUntil <= now) {
            throw new BackofficeApiError('conflict', 'the hold would end before its approval');
          }
        },
        carryOut: (_tx, { evidenceDocumentNumber }) => ({
          audit: { action: 'RETENTION_REQUEST_APPROVE', metadata: { evidenceDocumentNumber } },
          done: null,
        }),
      },
    );
    if (selfApproved) {
      this.metrics.securityEvent('self_approval');
    }
    if (isHoldKind(request.kind)) {
      await this.holdExecutions.afterApproval(approvalRequestId, { ...session, requestId });
    }
    return this.detail(approvalRequestId);
  }

  async reject(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
    input: RetentionRequestRejectRequest,
  ) {
    const now = this.clock.now();
    const { auditEventId } = await this.flow.reject(
      { session, requestId, approvalRequestId, now },
      input,
      () => ({ audit: { action: 'RETENTION_REQUEST_REJECT' }, done: null }),
    );
    await this.denials.pair(auditEventId);
    return this.detail(approvalRequestId);
  }

  /** The requester withdraws a request that waits for its decision; a hold request also needs the permission for holds. */
  async cancel(session: AdminRequestSession, requestId: string, approvalRequestId: string) {
    const now = this.clock.now();
    const { auditEventId } = await this.flow.cancel(
      { session, requestId, approvalRequestId, now },
      {
        permit: (request) => {
          if (isHoldKind(request.kind)) {
            requireHoldPermission(session);
          }
        },
        carryOut: () => ({ audit: { action: 'RETENTION_REQUEST_CANCEL' }, done: null }),
      },
    );
    await this.denials.pair(auditEventId);
    return this.detail(approvalRequestId);
  }

  /**
   * Checks that every target exists and can be opened, since an approval opens once, and counts vault objects by kind for
   * the approver, who cannot look them up.
   */
  private async openableTargets(
    type: 'RETAINED_IDENTITY' | 'RETAINED_VAULT_OBJECT',
    ids: string[],
  ): Promise<VaultObjectCounts> {
    const { prisma } = requireRetainedData(this.retained);
    let found: number;
    let counts: VaultObjectCounts = [];
    if (type === 'RETAINED_IDENTITY') {
      found = await prisma.retainedIdentity.count({ where: { id: { in: ids } } });
    } else {
      const groups = await prisma.retainedVaultObject.groupBy({
        by: ['target'],
        where: {
          id: { in: ids },
          target: { in: [...OPENABLE_VAULT_TARGETS] },
          ...OPENABLE_VAULT_OBJECT,
        },
        _count: { _all: true },
        orderBy: { target: 'asc' },
      });
      counts = groups.map((group) => ({ target: group.target, count: group._count._all }));
      found = counts.reduce((sum, { count }) => sum + count, 0);
    }
    if (found !== ids.length) {
      throw new BackofficeApiError(
        'invalid_request',
        'a target does not exist or cannot be opened',
      );
    }
    return counts;
  }

  /** What each request was made with and what it reached, from its audit rows; a purged audit row says nothing. */
  private async facts(approvalRequestIds: string[]): Promise<ReadonlyMap<string, RequestFacts>> {
    const rows = await this.prisma.adminAuditEvent.findMany({
      where: {
        approvalRequestId: { in: approvalRequestIds },
        action: { in: [...FACT_ACTIONS] },
        result: 'SUCCEEDED',
      },
      select: { approvalRequestId: true, metadata: true },
    });
    const facts = new Map<string, RequestFacts>();
    for (const { approvalRequestId, metadata } of rows) {
      const id = approvalRequestId ?? '';
      facts.set(id, requestFacts(facts.get(id) ?? NO_FACTS, metadata));
    }
    return facts;
  }

  private async find(
    client: Pick<BackofficeTransaction, 'adminApprovalRequest'>,
    approvalRequestId: string,
  ): Promise<RetentionRequestRow> {
    const request = await client.adminApprovalRequest.findFirst({
      where: { id: approvalRequestId, kind: { in: [...RETENTION_KINDS] } },
      select: RETENTION_REQUEST_SELECT,
    });
    if (!request) {
      throw new BackofficeApiError('not_found');
    }
    return request;
  }
}

/** The route takes both kinds of request; a hold needs its own permission (OA-R11). */
function requireHoldPermission(session: AdminRequestSession): void {
  if (!session.permissions.has('admin:restricted:retention-hold')) {
    throw new BackofficeApiError('permission_denied', 'a hold needs its own permission');
  }
}
