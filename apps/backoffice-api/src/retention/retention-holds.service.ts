import type { Prisma } from '@repo/database/client';
import {
  retainedVaultObjectTargetSchema,
  retentionHoldReasonSchema,
  type RetentionHold,
  type RetentionHoldDetailResponse,
  type RetentionHoldListQuery,
  type RetentionHoldListResponse,
} from '@repo/shared/backoffice';
import { shownStatus } from '../access-control/approval/approval-requests.service.js';
import type {
  BackofficeDisclosurePrisma,
  BackofficeRuntimePrisma,
} from '../platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import { nextPageAfter, pageCursor } from '../platform/http/keyset-page.js';
import type { Clock } from '../platform/time/clock.js';
import { openRequestOn } from './hold-request-drafts.js';
import {
  findOperatorHold,
  heldTarget,
  heldTargetType,
  heldUntil,
  OPERATOR_HOLD,
  OPERATOR_HOLD_SELECT,
  type OperatorHoldRow,
} from './operator-holds.js';
import { requireRetainedData, type RetainedDataAccess } from './retained-data-access.js';
import { WAITING_HOLD_REQUEST, type VaultObjectCounts } from './retention-request-records.js';

const HOLD_REQUEST_SELECT = {
  id: true,
  kind: true,
  status: true,
  expiresAt: true,
  retentionCaseId: true,
  evidenceDocumentNumber: true,
} satisfies Prisma.AdminApprovalRequestSelect;

type HoldRequestRow = Prisma.AdminApprovalRequestGetPayload<{ select: typeof HOLD_REQUEST_SELECT }>;

/**
 * The holds that approved requests placed and nobody released (OA-R11): codes, counts, ids and times, never the retained
 * data. The holds come from the disclosure account and the requests about them from the runtime account.
 */
export class RetentionHoldsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly retained: RetainedDataAccess | null,
    private readonly clock: Clock,
  ) {}

  async list(query: RetentionHoldListQuery): Promise<RetentionHoldListResponse> {
    const { prisma } = requireRetainedData(this.retained);
    const now = this.clock.now();
    const cursor = pageCursor(query);
    const reviewDue = { ...OPERATOR_HOLD, reviewDueAt: { lte: now } };
    const rows = await prisma.retentionCase.findMany({
      where: {
        AND: [
          query.reviewDue ? reviewDue : OPERATOR_HOLD,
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
      select: OPERATOR_HOLD_SELECT,
    });
    return {
      holds: await this.serialize(prisma, rows, now),
      attention: {
        reviewDue: await prisma.retentionCase.count({ where: reviewDue }),
        waiting: await this.prisma.adminApprovalRequest.count({ where: WAITING_HOLD_REQUEST }),
      },
      nextPage: nextPageAfter(rows, query.limit, (row) => row.createdAt),
    };
  }

  async detail(retentionCaseId: string): Promise<RetentionHoldDetailResponse> {
    const { prisma } = requireRetainedData(this.retained);
    const row = await findOperatorHold(prisma, retentionCaseId);
    const [hold] = row ? await this.serialize(prisma, [row], this.clock.now()) : [];
    if (!row || !hold) {
      throw new BackofficeApiError('not_found');
    }
    return { hold, target: await heldTarget(prisma, row) };
  }

  private async serialize(
    prisma: BackofficeDisclosurePrisma,
    rows: readonly OperatorHoldRow[],
    now: Date,
  ): Promise<RetentionHold[]> {
    if (rows.length === 0) {
      return [];
    }
    const counts = await vaultObjectCounts(
      prisma,
      rows.map((row) => row.id),
    );
    const evidence = await this.lastApproved(rows);
    const open = await this.prisma.adminApprovalRequest.findMany({
      where: { OR: rows.map((row) => openRequestOn(row, now)) },
      select: HOLD_REQUEST_SELECT,
    });
    return rows.map((row) => {
      const openRequest = open.find((request) => concerns(request, row));
      return {
        retentionCaseId: row.id,
        reason: retentionHoldReasonSchema.parse(row.reason),
        legalHoldReason: row.legalHoldReason,
        targetType: heldTargetType(row),
        identityCount: row._count.identityHolds,
        vaultObjectCounts: counts.get(row.id) ?? [],
        holdUntil: heldUntil(row)?.toISOString() ?? null,
        reviewDueAt: row.reviewDueAt?.toISOString() ?? null,
        reviewDue: row.reviewDueAt !== null && row.reviewDueAt <= now,
        evidenceDocumentNumber:
          evidence.find((request) => concerns(request, row))?.evidenceDocumentNumber ?? null,
        placedAt: row.createdAt.toISOString(),
        openRequest: openRequest
          ? {
              id: openRequest.id,
              kind:
                openRequest.kind === 'RETENTION_HOLD' ? openRequest.kind : 'RETENTION_HOLD_RELEASE',
              status: shownStatus(openRequest, now),
            }
          : null,
      };
    });
  }

  /** The approved requests that placed or continued these holds, the last decision first. */
  private lastApproved(rows: readonly OperatorHoldRow[]): Promise<HoldRequestRow[]> {
    return this.prisma.adminApprovalRequest.findMany({
      where: {
        kind: 'RETENTION_HOLD',
        status: 'APPROVED',
        OR: [
          { id: { in: rows.flatMap((row) => row.adminApprovalRequestId ?? []) } },
          { retentionCaseId: { in: rows.map((row) => row.id) } },
        ],
      },
      orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
      select: HOLD_REQUEST_SELECT,
    });
  }
}

/** Whether the request placed this hold, or asks to continue or release it. */
function concerns(request: HoldRequestRow, hold: OperatorHoldRow): boolean {
  return request.retentionCaseId === hold.id || request.id === hold.adminApprovalRequestId;
}

/** The vault objects each case holds, by kind: one grouped count per kind, however many cases the page has. */
async function vaultObjectCounts(
  prisma: BackofficeDisclosurePrisma,
  retentionCaseIds: string[],
): Promise<ReadonlyMap<string, VaultObjectCounts>> {
  const counts = new Map<string, VaultObjectCounts>();
  for (const target of retainedVaultObjectTargetSchema.options) {
    const groups = await prisma.retainedVaultObjectHold.groupBy({
      by: ['retentionCaseId'],
      where: {
        retentionCaseId: { in: retentionCaseIds },
        releasedAt: null,
        retainedVaultObject: { target },
      },
      _count: { _all: true },
    });
    for (const { retentionCaseId, _count } of groups) {
      counts.set(retentionCaseId, [
        ...(counts.get(retentionCaseId) ?? []),
        { target, count: _count._all },
      ]);
    }
  }
  return counts;
}
