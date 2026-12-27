import { createHash } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import {
  retainedIdentityItemSchema,
  retainedVaultObjectTargetSchema,
  retentionHoldReasonSchema,
  retentionHoldReleaseReasonSchema,
  retentionRequestRejectReasonSchema,
  RETENTION_DISCLOSURE_WINDOW_HOURS,
  type RetainedVaultObjectTarget,
  type RetentionRequest,
  type RetentionRequestCreate,
  type RetentionTarget,
} from '@repo/shared/backoffice';
import { shownStatus } from '#operator/access-control/approval/approval-requests.service.js';
import type { AuditMetadata } from '#operator/audit/admin-audit-writer.js';
import { HOUR_MS } from '#platform/time/clock.js';

export type DisclosureRequestCreate = Extract<
  RetentionRequestCreate,
  { kind: 'RETENTION_DISCLOSURE' }
>;
export type HoldRequestCreate = Extract<RetentionRequestCreate, { kind: 'RETENTION_HOLD' }>;
export type HoldReleaseCreate = Extract<RetentionRequestCreate, { kind: 'RETENTION_HOLD_RELEASE' }>;
export type VaultObjectCounts = RetentionRequest['vaultObjectCounts'];

export const DISCLOSURE_KIND = 'RETENTION_DISCLOSURE';
/** The requests that place or continue a hold, and the ones that release it. */
export const HOLD_KINDS = ['RETENTION_HOLD', 'RETENTION_HOLD_RELEASE'] as const;
export type HoldKind = (typeof HOLD_KINDS)[number];
/** The kinds this module decides; the role and legal requests share the table. */
export const RETENTION_KINDS = [DISCLOSURE_KIND, ...HOLD_KINDS] as const;

/** An approved hold request that was not carried out yet: the approval commits first (OA-R11). */
export const WAITING_HOLD_REQUEST = {
  kind: { in: [...HOLD_KINDS] },
  status: 'APPROVED',
  consumedAt: null,
} satisfies Prisma.AdminApprovalRequestWhereInput;

export const RETENTION_REQUEST_SELECT = {
  id: true,
  kind: true,
  status: true,
  contentDigest: true,
  evidenceDocumentNumber: true,
  retentionTargetType: true,
  retentionTargetIds: true,
  retentionAccessReason: true,
  retentionIdentityItems: true,
  retentionIncludeExport: true,
  retentionHoldReason: true,
  retentionLegalHoldReason: true,
  retentionHoldUntil: true,
  retentionCaseId: true,
  retentionReleaseReason: true,
  requestedByAccountId: true,
  expiresAt: true,
  decidedByAccountId: true,
  closedAt: true,
  decisionReason: true,
  selfApproved: true,
  consumedAt: true,
  createdAt: true,
} satisfies Prisma.AdminApprovalRequestSelect;

export type RetentionRequestRow = Prisma.AdminApprovalRequestGetPayload<{
  select: typeof RETENTION_REQUEST_SELECT;
}>;

const TARGET_TYPES = {
  RETAINED_IDENTITY: 'IDENTITY_ANCHOR',
  RETAINED_VAULT_OBJECT: 'VAULT_OBJECT',
} as const satisfies Record<RetentionTarget['type'], string>;

export function databaseTargetType(type: RetentionTarget['type']) {
  return TARGET_TYPES[type];
}

function requestTarget(row: RetentionRequestRow): RetentionTarget {
  if (row.retentionTargetType === null) {
    throw new Error('a retention request has no target type');
  }
  return {
    type:
      row.retentionTargetType === 'IDENTITY_ANCHOR' ? 'RETAINED_IDENTITY' : 'RETAINED_VAULT_OBJECT',
    ids: row.retentionTargetIds,
  };
}

function evidenceOf(row: RetentionRequestRow): string {
  if (row.evidenceDocumentNumber === null) {
    throw new Error('a retention request has no evidence document number');
  }
  return row.evidenceDocumentNumber;
}

export function isHoldKind(kind: string): kind is HoldKind {
  return (HOLD_KINDS as readonly string[]).includes(kind);
}

/** What a request to place, continue or release a hold names. The database CHECKs keep its columns. */
export function holdContent(row: RetentionRequestRow): HoldRequestCreate | HoldReleaseCreate {
  const evidenceDocumentNumber = evidenceOf(row);
  if (row.kind === 'RETENTION_HOLD_RELEASE') {
    if (row.retentionCaseId === null) {
      throw new Error('a release request has no retention case');
    }
    return {
      kind: row.kind,
      retentionCaseId: row.retentionCaseId,
      releaseReason: retentionHoldReleaseReasonSchema.parse(row.retentionReleaseReason),
      evidenceDocumentNumber,
    };
  }
  return {
    kind: 'RETENTION_HOLD',
    reason: retentionHoldReasonSchema.parse(row.retentionHoldReason),
    ...(row.retentionLegalHoldReason ? { legalHoldReason: row.retentionLegalHoldReason } : {}),
    evidenceDocumentNumber,
    target: requestTarget(row),
    holdUntil: row.retentionHoldUntil?.toISOString() ?? null,
    ...(row.retentionCaseId ? { retentionCaseId: row.retentionCaseId } : {}),
  };
}

export function requestContent(row: RetentionRequestRow): RetentionRequestCreate {
  return isHoldKind(row.kind) ? holdContent(row) : disclosureContent(row);
}

/** What a disclosure request names. The database CHECKs keep these columns on every such request. */
export function disclosureContent(row: RetentionRequestRow): DisclosureRequestCreate {
  const { retentionAccessReason: reason } = row;
  if (reason === null) {
    throw new Error('a disclosure request has no reason');
  }
  const target = requestTarget(row);
  return {
    kind: DISCLOSURE_KIND,
    reason,
    evidenceDocumentNumber: evidenceOf(row),
    target,
    ...(target.type === 'RETAINED_IDENTITY'
      ? {
          identityItems: row.retentionIdentityItems.map((item) =>
            retainedIdentityItemSchema.parse(item),
          ),
        }
      : {}),
    includeExport: row.retentionIncludeExport,
  };
}

/**
 * Digest of what the request opens. The order in which the officer picked targets and items does not change it; the
 * counts by kind are part of it, because the approver judges by them.
 */
export function disclosureDigest(
  content: DisclosureRequestCreate,
  counts: VaultObjectCounts,
): string {
  return canonicalDigest([
    content.kind,
    content.reason,
    content.evidenceDocumentNumber,
    content.target.type,
    [...content.target.ids].sort(),
    [...(content.identityItems ?? [])].sort(),
    content.includeExport,
    counts.map(({ target, count }) => [target, count]).sort(),
  ]);
}

/** Digest of what the request places, continues or releases, with the two facts the approver judges by. */
export function holdDigest(
  content: HoldRequestCreate | HoldReleaseCreate,
  counts: VaultObjectCounts,
  earliestDisposeAfter: Date | null,
): string {
  if (content.kind === 'RETENTION_HOLD_RELEASE') {
    return canonicalDigest([
      content.kind,
      content.retentionCaseId,
      content.releaseReason,
      content.evidenceDocumentNumber,
    ]);
  }
  return canonicalDigest([
    content.kind,
    content.reason,
    content.legalHoldReason ?? null,
    content.evidenceDocumentNumber,
    content.target.type,
    [...content.target.ids].sort(),
    content.holdUntil === null ? null : new Date(content.holdUntil).toISOString(),
    content.retentionCaseId ?? null,
    counts.map(({ target, count }) => [target, count]).sort(),
    earliestDisposeAfter?.toISOString() ?? null,
  ]);
}

function canonicalDigest(values: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(values), 'utf8').digest('hex');
}

const COUNT_KEY_PREFIX = 'count_';

/** The request has no column for the counts, so its audit row keeps them, one key per kind. */
export function countMetadata(counts: VaultObjectCounts): AuditMetadata {
  return Object.fromEntries(
    counts.map(({ target, count }) => [`${COUNT_KEY_PREFIX}${target}`, count]),
  );
}

/** What the audit rows of a request say about it, which its own row has no column for. */
export interface RequestFacts {
  readonly counts: VaultObjectCounts;
  /** Requests to place or continue a hold. */
  readonly earliestDisposeAfter?: string | null;
  /** Hold requests that were carried out. */
  readonly appliedTargetCount?: number;
}

export const NO_FACTS: RequestFacts = { counts: [] };

/** The succeeded audit rows that {@link requestFacts} reads. */
export const FACT_ACTIONS = [
  'RETENTION_DISCLOSURE_REQUEST',
  'RETENTION_HOLD_REQUEST',
  'RETENTION_HOLD_RELEASE_REQUEST',
  'RETENTION_HOLD_PLACE',
  'RETENTION_HOLD_RELEASE',
] as const;

/** The facts a request was made with, or the facts of its execution, joined to `known`. */
export function requestFacts(known: RequestFacts, metadata: unknown): RequestFacts {
  if (metadata === null || typeof metadata !== 'object') {
    return known;
  }
  const { earliestDisposeAfter, appliedTargetCount } = metadata as Record<string, unknown>;
  const counts = countsFromMetadata(metadata);
  return {
    ...known,
    ...(counts.length > 0 ? { counts } : {}),
    ...(earliestDisposeAfter === null || typeof earliestDisposeAfter === 'string'
      ? { earliestDisposeAfter }
      : {}),
    ...(typeof appliedTargetCount === 'number' ? { appliedTargetCount } : {}),
  };
}

function countsFromMetadata(metadata: unknown): VaultObjectCounts {
  if (metadata === null || typeof metadata !== 'object') {
    return [];
  }
  const values = metadata as Record<string, unknown>;
  return retainedVaultObjectTargetSchema.options.flatMap((target: RetainedVaultObjectTarget) => {
    const count = values[`${COUNT_KEY_PREFIX}${target}`];
    return typeof count === 'number' ? [{ target, count }] : [];
  });
}

export function serializeRetentionRequest(
  row: RetentionRequestRow,
  { counts, earliestDisposeAfter, appliedTargetCount }: RequestFacts,
  now: Date,
): RetentionRequest {
  const content = requestContent(row);
  return {
    id: row.id,
    kind: content.kind,
    status: shownStatus(row, now),
    contentDigest: row.contentDigest,
    content,
    vaultObjectCounts: counts,
    requestedByAccountId: row.requestedByAccountId,
    expiresAt: row.expiresAt.toISOString(),
    decidedByAccountId: row.decidedByAccountId,
    closedAt: row.closedAt?.toISOString() ?? null,
    // Only a rejection has a reason, and it is one of the fixed codes (OA-R7).
    decisionReason:
      row.status === 'REJECTED'
        ? retentionRequestRejectReasonSchema.parse(row.decisionReason)
        : null,
    selfApproved: row.selfApproved,
    consumedAt: row.consumedAt?.toISOString() ?? null,
    ...(earliestDisposeAfter === undefined ? {} : { earliestDisposeAfter }),
    ...(appliedTargetCount === undefined ? {} : { appliedTargetCount }),
    createdAt: row.createdAt.toISOString(),
  };
}

export const DISCLOSURE_WINDOW_MS = RETENTION_DISCLOSURE_WINDOW_HOURS * HOUR_MS;

/** Why an opening ends without its data; the `cause` in the metadata of its audit row. */
export type DisclosureRefusal =
  'not_requester' | 'not_approved' | 'already_opened' | 'approval_expired';

/**
 * Whether this operator may open the request now, else why not. `now` is the application clock, which also stamped the
 * approval time (`closedAt`).
 */
export function disclosureRefusal(
  row: Pick<RetentionRequestRow, 'requestedByAccountId' | 'status' | 'consumedAt' | 'closedAt'>,
  accountId: string,
  now: Date,
): DisclosureRefusal | null {
  if (row.requestedByAccountId !== accountId) {
    return 'not_requester';
  }
  if (row.status !== 'APPROVED' || row.closedAt === null) {
    return 'not_approved';
  }
  if (row.consumedAt !== null) {
    return 'already_opened';
  }
  return now.getTime() - row.closedAt.getTime() >= DISCLOSURE_WINDOW_MS ? 'approval_expired' : null;
}
