import type { Prisma } from '@repo/database/client';
import type { RetentionTarget } from '@repo/shared/backoffice';
import type { AdminAuditRecord, AuditMetadata } from '#operator/audit/admin-audit-writer.js';
import type { BackofficeDisclosurePrisma } from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import { findOperatorHold, heldTarget, heldUntil, type OperatorHoldRow } from './operator-holds.js';
import { requireRetainedData, type RetainedDataAccess } from './retained-data-access.js';
import {
  countMetadata,
  databaseTargetType,
  holdDigest,
  WAITING_HOLD_REQUEST,
  type HoldReleaseCreate,
  type HoldRequestCreate,
  type VaultObjectCounts,
} from './retention-request-records.js';

/** A hold that is not a legal hold ends within three years of its request (OA-R11). */
const MAX_HOLD_YEARS = 3;

/** A checked request, before it is written: its columns, its audit row and what it may not stand beside. */
export interface RequestDraft {
  readonly contentDigest: string;
  readonly columns: Partial<Prisma.AdminApprovalRequestUncheckedCreateInput>;
  readonly action: AdminAuditRecord['action'];
  readonly metadata: AuditMetadata;
  /** A request that matches this refuses the new one; read in the transaction that writes it. */
  readonly conflict?: Prisma.AdminApprovalRequestWhereInput;
}

interface TargetFacts {
  readonly found: number;
  readonly counts: VaultObjectCounts;
  readonly earliestDisposeAfter: Date | null;
}

/** Checks a request to place, continue or release a hold against the retained rows (OA-R11). */
export class HoldRequestDrafts {
  constructor(private readonly retained: RetainedDataAccess | null) {}

  async draft(input: HoldRequestCreate | HoldReleaseCreate, now: Date): Promise<RequestDraft> {
    const { prisma } = requireRetainedData(this.retained);
    return input.kind === 'RETENTION_HOLD'
      ? this.hold(prisma, input, now)
      : this.release(prisma, input, now);
  }

  private async hold(
    prisma: BackofficeDisclosurePrisma,
    input: HoldRequestCreate,
    now: Date,
  ): Promise<RequestDraft> {
    const holdUntil = input.holdUntil === null ? null : new Date(input.holdUntil);
    refuseUnless(holdUntil === null || holdUntil > now, 'the hold ends before it starts');
    refuseUnless(
      input.reason === 'LEGAL_HOLD' || (holdUntil !== null && holdUntil <= latestHoldEnd(now)),
      'the hold ends more than three years from now',
    );
    const target = { type: input.target.type, ids: [...input.target.ids].sort() };
    const current = input.retentionCaseId
      ? await this.continued(prisma, input, target, holdUntil)
      : null;
    const { found, counts, earliestDisposeAfter } = await targetFacts(prisma, target);
    refuseUnless(found === target.ids.length, 'a target does not exist');
    return {
      contentDigest: holdDigest(input, counts, earliestDisposeAfter),
      columns: {
        retentionTargetType: databaseTargetType(target.type),
        retentionTargetIds: target.ids,
        retentionHoldReason: input.reason,
        retentionLegalHoldReason: input.legalHoldReason ?? null,
        retentionHoldUntil: holdUntil,
        retentionCaseId: current?.id ?? null,
      },
      action: 'RETENTION_HOLD_REQUEST',
      metadata: {
        holdReason: input.reason,
        legalHoldReason: input.legalHoldReason ?? null,
        evidenceDocumentNumber: input.evidenceDocumentNumber,
        targetType: target.type,
        targetCount: target.ids.length,
        holdUntil: holdUntil?.toISOString() ?? null,
        continued: current !== null,
        earliestDisposeAfter: earliestDisposeAfter?.toISOString() ?? null,
        ...countMetadata(counts),
      },
      ...(current ? { conflict: openRequestOn(current, now) } : {}),
    };
  }

  /** The hold the request continues: the same reason and targets, and an end that is not earlier. */
  private async continued(
    prisma: BackofficeDisclosurePrisma,
    input: HoldRequestCreate,
    target: RetentionTarget,
    holdUntil: Date | null,
  ): Promise<OperatorHoldRow> {
    const current = await requireOperatorHold(prisma, input.retentionCaseId!);
    refuseUnless(
      current.reason === input.reason &&
        current.legalHoldReason === (input.legalHoldReason ?? null),
      'a hold continues for its own reason',
    );
    const held = await heldTarget(prisma, current);
    refuseUnless(
      held.type === target.type && held.ids.toSorted().join() === target.ids.join(),
      'a hold continues for its own targets',
    );
    const end = heldUntil(current);
    refuseUnless(
      holdUntil === null || (end !== null && holdUntil >= end),
      'a hold does not get shorter',
    );
    return current;
  }

  private async release(
    prisma: BackofficeDisclosurePrisma,
    input: HoldReleaseCreate,
    now: Date,
  ): Promise<RequestDraft> {
    const current = await requireOperatorHold(prisma, input.retentionCaseId);
    return {
      contentDigest: holdDigest(input, [], null),
      columns: { retentionCaseId: current.id, retentionReleaseReason: input.releaseReason },
      action: 'RETENTION_HOLD_RELEASE_REQUEST',
      metadata: {
        releaseReason: input.releaseReason,
        evidenceDocumentNumber: input.evidenceDocumentNumber,
      },
      conflict: openRequestOn(current, now),
    };
  }
}

function refuseUnless(allowed: boolean, message: string): void {
  if (!allowed) {
    throw new BackofficeApiError('invalid_request', message);
  }
}

function latestHoldEnd(now: Date): Date {
  const end = new Date(now);
  end.setUTCFullYear(end.getUTCFullYear() + MAX_HOLD_YEARS);
  return end;
}

async function requireOperatorHold(
  prisma: BackofficeDisclosurePrisma,
  retentionCaseId: string,
): Promise<OperatorHoldRow> {
  const row = await findOperatorHold(prisma, retentionCaseId);
  if (!row) {
    throw new BackofficeApiError('invalid_request', 'no approved request placed this hold');
  }
  return row;
}

/**
 * What still waits about a hold: a request to continue or release it, or the one that placed it and has targets left.
 * Without the last one, the timer would hold the rest of the targets after the release.
 */
export function openRequestOn(
  hold: Pick<OperatorHoldRow, 'id' | 'adminApprovalRequestId'>,
  now: Date,
): Prisma.AdminApprovalRequestWhereInput {
  return {
    OR: [
      { retentionCaseId: hold.id, status: 'PENDING', expiresAt: { gt: now } },
      { ...WAITING_HOLD_REQUEST, retentionCaseId: hold.id },
      ...(hold.adminApprovalRequestId
        ? [{ ...WAITING_HOLD_REQUEST, id: hold.adminApprovalRequestId }]
        : []),
    ],
  };
}

async function targetFacts(
  prisma: BackofficeDisclosurePrisma,
  { type, ids }: RetentionTarget,
): Promise<TargetFacts> {
  if (type === 'RETAINED_IDENTITY') {
    const rows = await prisma.retainedIdentity.aggregate({
      where: { id: { in: ids } },
      _count: { _all: true },
      _min: { disposeAfter: true },
    });
    return {
      found: rows._count._all,
      counts: [],
      earliestDisposeAfter: rows._min.disposeAfter,
    };
  }
  const groups = await prisma.retainedVaultObject.groupBy({
    by: ['target'],
    where: { id: { in: ids } },
    _count: { _all: true },
    _min: { disposeAfter: true },
    orderBy: { target: 'asc' },
  });
  return {
    found: groups.reduce((sum, group) => sum + group._count._all, 0),
    counts: groups.map((group) => ({ target: group.target, count: group._count._all })),
    earliestDisposeAfter: groups.reduce<Date | null>((earliest, { _min: { disposeAfter } }) => {
      return disposeAfter && (!earliest || disposeAfter < earliest) ? disposeAfter : earliest;
    }, null),
  };
}
