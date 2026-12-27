import { retainedEmailHash } from '@repo/retention-data-access';
import type {
  RetentionLookupRequest,
  RetentionLookupResponse,
  RetentionVaultObjectLookupRequest,
  RetentionVaultObjectLookupResponse,
} from '@repo/shared/backoffice';
import { Prisma } from '@repo/database/client';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditMetadata,
} from '#operator/audit/admin-audit-writer.js';
import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { nextPageAfter, pageCursor } from '#platform/http/keyset-page.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { requireRetainedData, type RetainedDataAccess } from './retained-data-access.js';

// The holds that still keep the row; their reasons are all a lookup says about them.
const ACTIVE_HOLDS = {
  where: { releasedAt: null },
  select: { holdReason: true },
} as const;

const VAULT_OBJECT_LOOKUP_SELECT = {
  id: true,
  target: true,
  retainedAt: true,
  disposeAfter: true,
  holds: ACTIVE_HOLDS,
} satisfies Prisma.RetainedVaultObjectSelect;

/** An object without its payload, or one left for a manual review, never opens; a lookup leaves it out. */
export const OPENABLE_VAULT_OBJECT = {
  state: 'RETAINED',
  encryptedPayload: { not: Prisma.DbNull },
} satisfies Prisma.RetainedVaultObjectWhereInput;

/**
 * Finds the targets of a retention request (OA-R11). A lookup is not a disclosure: it needs no approval, never selects a
 * payload column, and answers ids, times and hold reasons once the audit rows that name every id it found have committed.
 * The email it was given stays in no row, log line or URL.
 */
export class RetentionLookupService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly retained: RetainedDataAccess | null,
  ) {}

  async identities(
    session: AdminRequestSession,
    input: RetentionLookupRequest,
    requestId: string,
  ): Promise<RetentionLookupResponse> {
    const retained = requireRetainedData(this.retained);
    const rows = await retained.prisma.retainedIdentity.findMany({
      where:
        'email' in input
          ? { emailHash: retainedEmailHash(retained.identityHmacKey, input.email) }
          : { id: input.retainedIdentityId },
      orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, deletedAt: true, disposeAfter: true, holds: ACTIVE_HOLDS },
    });
    await this.record(session, requestId, 'RETAINED_IDENTITY', rows, {
      lookup: 'email' in input ? 'IDENTITY_EMAIL' : 'IDENTITY_ID',
    });
    return {
      identities: rows.map((row) => ({
        retainedIdentityId: row.id,
        deletedAt: row.deletedAt.toISOString(),
        disposeAfter: row.disposeAfter?.toISOString() ?? null,
        activeHoldReasons: holdReasons(row.holds),
      })),
    };
  }

  async vaultObjects(
    session: AdminRequestSession,
    input: RetentionVaultObjectLookupRequest,
    requestId: string,
  ): Promise<RetentionVaultObjectLookupResponse> {
    const retained = requireRetainedData(this.retained);
    const single = 'retainedVaultObjectId' in input;
    const cursor = single ? null : pageCursor(input);
    const rows = await retained.prisma.retainedVaultObject.findMany({
      where: single
        ? { id: input.retainedVaultObjectId, ...OPENABLE_VAULT_OBJECT }
        : {
            subjectRetainedIdentityId: input.retainedIdentityId,
            target: input.target,
            ...OPENABLE_VAULT_OBJECT,
            ...(cursor
              ? {
                  retainedAt: { lte: cursor.time },
                  OR: [
                    { retainedAt: { lt: cursor.time } },
                    { retainedAt: cursor.time, id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
      orderBy: [{ retainedAt: 'desc' }, { id: 'desc' }],
      take: single ? 1 : input.limit,
      select: VAULT_OBJECT_LOOKUP_SELECT,
    });
    await this.record(session, requestId, 'RETAINED_VAULT_OBJECT', rows, {
      lookup: single ? 'VAULT_OBJECT_ID' : 'VAULT_OBJECT_LIST',
      ...(single ? {} : { vaultTarget: input.target }),
    });
    return {
      objects: rows.map((row) => ({
        retainedVaultObjectId: row.id,
        target: row.target,
        retainedAt: row.retainedAt.toISOString(),
        disposeAfter: row.disposeAfter?.toISOString() ?? null,
        activeHoldReasons: holdReasons(row.holds),
      })),
      nextPage: single ? null : nextPageAfter(rows, input.limit, (row) => row.retainedAt),
    };
  }

  /** One audit row per target found, or one row without a target; the caller answers after they commit (OA-R7). */
  private async record(
    session: AdminRequestSession,
    requestId: string,
    targetType: 'RETAINED_IDENTITY' | 'RETAINED_VAULT_OBJECT',
    rows: readonly { readonly id: string }[],
    lookup: AuditMetadata,
  ): Promise<void> {
    const common = {
      ...adminActor({ ...session, requestId }),
      action: 'RETENTION_LOOKUP',
      result: 'SUCCEEDED',
      metadata: { ...lookup, found: rows.length },
    } as const;
    await this.prisma.$transaction(async (tx) => {
      if (rows.length === 0) {
        await this.audit.record(tx, common);
      }
      for (const row of rows) {
        await this.audit.record(tx, { ...common, targetType, targetId: row.id });
      }
    });
  }
}

function holdReasons<Reason extends string>(
  holds: readonly { readonly holdReason: Reason }[],
): Reason[] {
  return [...new Set(holds.map((hold) => hold.holdReason))].sort();
}
