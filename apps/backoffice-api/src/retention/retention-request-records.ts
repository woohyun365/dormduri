import { createHash } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import {
  retainedIdentityItemSchema,
  retainedVaultObjectTargetSchema,
  retentionRequestRejectReasonSchema,
  RETENTION_DISCLOSURE_WINDOW_HOURS,
  type RetainedVaultObjectTarget,
  type RetentionRequest,
  type RetentionRequestCreate,
  type RetentionTarget,
} from '@repo/shared/backoffice';
import { shownStatus } from '../access-control/approval/approval-requests.service.js';
import type { AuditMetadata } from '../audit/admin-audit-writer.js';
import { HOUR_MS } from '../platform/time/clock.js';

export type DisclosureRequestCreate = Extract<
  RetentionRequestCreate,
  { kind: 'RETENTION_DISCLOSURE' }
>;
export type VaultObjectCounts = RetentionRequest['vaultObjectCounts'];

/** This module decides and opens disclosure requests only; the hold kinds share the table. */
export const DISCLOSURE_KIND = 'RETENTION_DISCLOSURE';

export const DISCLOSURE_REQUEST_SELECT = {
  id: true,
  status: true,
  contentDigest: true,
  evidenceDocumentNumber: true,
  retentionTargetType: true,
  retentionTargetIds: true,
  retentionAccessReason: true,
  retentionIdentityItems: true,
  retentionIncludeExport: true,
  requestedByAccountId: true,
  expiresAt: true,
  decidedByAccountId: true,
  closedAt: true,
  decisionReason: true,
  selfApproved: true,
  consumedAt: true,
  createdAt: true,
} satisfies Prisma.AdminApprovalRequestSelect;

export type DisclosureRequestRow = Prisma.AdminApprovalRequestGetPayload<{
  select: typeof DISCLOSURE_REQUEST_SELECT;
}>;

const TARGET_TYPES = {
  RETAINED_IDENTITY: 'IDENTITY_ANCHOR',
  RETAINED_VAULT_OBJECT: 'VAULT_OBJECT',
} as const satisfies Record<RetentionTarget['type'], string>;

export function databaseTargetType(type: RetentionTarget['type']) {
  return TARGET_TYPES[type];
}

/** What a disclosure request names. The database CHECKs keep these columns on every such request. */
export function disclosureContent(row: DisclosureRequestRow): DisclosureRequestCreate {
  const { retentionTargetType, retentionAccessReason: reason, evidenceDocumentNumber } = row;
  if (retentionTargetType === null || reason === null || evidenceDocumentNumber === null) {
    throw new Error('a disclosure request has no target type, reason or evidence number');
  }
  const identity = retentionTargetType === 'IDENTITY_ANCHOR';
  return {
    kind: DISCLOSURE_KIND,
    reason,
    evidenceDocumentNumber,
    target: {
      type: identity ? 'RETAINED_IDENTITY' : 'RETAINED_VAULT_OBJECT',
      ids: row.retentionTargetIds,
    },
    ...(identity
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
  const canonical = JSON.stringify([
    content.kind,
    content.reason,
    content.evidenceDocumentNumber,
    content.target.type,
    [...content.target.ids].sort(),
    [...(content.identityItems ?? [])].sort(),
    content.includeExport,
    counts.map(({ target, count }) => [target, count]).sort(),
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

const COUNT_KEY_PREFIX = 'count_';

/** The request has no column for the counts, so its audit row keeps them, one key per kind. */
export function countMetadata(counts: VaultObjectCounts): AuditMetadata {
  return Object.fromEntries(
    counts.map(({ target, count }) => [`${COUNT_KEY_PREFIX}${target}`, count]),
  );
}

export function countsFromMetadata(metadata: unknown): VaultObjectCounts {
  if (metadata === null || typeof metadata !== 'object') {
    return [];
  }
  const values = metadata as Record<string, unknown>;
  return retainedVaultObjectTargetSchema.options.flatMap((target: RetainedVaultObjectTarget) => {
    const count = values[`${COUNT_KEY_PREFIX}${target}`];
    return typeof count === 'number' ? [{ target, count }] : [];
  });
}

export function serializeDisclosureRequest(
  row: DisclosureRequestRow,
  counts: VaultObjectCounts,
  now: Date,
): RetentionRequest {
  return {
    id: row.id,
    kind: DISCLOSURE_KIND,
    status: shownStatus(row, now),
    contentDigest: row.contentDigest,
    content: disclosureContent(row),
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
  row: Pick<DisclosureRequestRow, 'requestedByAccountId' | 'status' | 'consumedAt' | 'closedAt'>,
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
