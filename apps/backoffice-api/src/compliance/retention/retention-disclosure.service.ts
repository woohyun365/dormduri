import {
  retainedIdentityItemSchema,
  type RetentionDisclosureResponse,
} from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import {
  BULK_TARGET_VIEW_LIMIT,
  BULK_TARGET_VIEW_WINDOW_MS,
} from '#operator/audit/target-view-audit.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import type { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { addMs, type Clock } from '#platform/time/clock.js';
import { errorName } from '#platform/observability/error-name.js';
import type { DisclosureDenials } from './disclosure-denials.js';
import { requireRetainedData, type RetainedDataAccess } from './retained-data-access.js';
import { openIdentity, openVaultObject } from './retained-payloads.js';
import { accessLogRows } from './retention-access-log.js';
import {
  databaseTargetType,
  DISCLOSURE_KIND,
  RETENTION_REQUEST_SELECT,
  disclosureContent,
  disclosureRefusal,
  type RetentionRequestRow,
} from './retention-request-records.js';

/**
 * The wait for the one disclosure connection and the whole opening, together under the BFF's ten second limit. An
 * opening that cannot get the connection in time ends before it uses the approval.
 */
export const DISCLOSURE_TRANSACTION = { maxWait: 2_000, timeout: 7_000 } as const;

interface Opening {
  readonly request: RetentionRequestRow;
  readonly auditEventId: string;
  readonly openedAt: Date;
  readonly bulk: boolean;
}

type Verdict =
  | { readonly opening: Opening }
  | { readonly refusedAuditEventId: string; code: 'permission_denied' | 'conflict' };

/**
 * The one opening of an approved disclosure request (OA-R11). The disclosure transaction starts first, because it holds the
 * only connection to the retained tables; inside it the runtime account marks the approval used and writes the audit row
 * in a transaction of its own, and only after that commit are the targets read, opened and logged. The answer leaves
 * after the access log has committed. Once the approval is used it stays used, whatever happens next.
 */
export class RetentionDisclosureService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly retained: RetainedDataAccess | null,
    private readonly denials: DisclosureDenials,
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
    private readonly clock: Clock,
  ) {}

  async open(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
  ): Promise<RetentionDisclosureResponse> {
    const retained = requireRetainedData(this.retained);
    let opening: Opening | null = null;
    let result: { response: RetentionDisclosureResponse } | Exclude<Verdict, { opening: Opening }>;
    try {
      result = await retained.prisma.$transaction(async (tx) => {
        const verdict = await this.useApproval(session, requestId, approvalRequestId);
        if (!('opening' in verdict)) {
          return verdict;
        }
        opening = verdict.opening;
        return { response: await this.disclose(tx, retained, verdict.opening, requestId) };
      }, DISCLOSURE_TRANSACTION);
    } catch (error) {
      if (opening) {
        await this.recordFailure(session, requestId, approvalRequestId);
      }
      throw error;
    }
    if ('response' in result) {
      return result.response;
    }
    // The disclosure connection is free again, so the pair of the refusal can use it.
    await this.denials.pair(result.refusedAuditEventId);
    throw new BackofficeApiError(result.code);
  }

  /** Decides and marks the opening. A refusal commits its audit row here and is answered as an error afterwards. */
  private async useApproval(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
  ): Promise<Verdict> {
    const actor = adminActor({ ...session, requestId });
    const verdict = await this.prisma.serializable<Verdict>(async (tx) => {
      const request = await tx.adminApprovalRequest.findFirst({
        where: { id: approvalRequestId, kind: DISCLOSURE_KIND },
        select: RETENTION_REQUEST_SELECT,
      });
      if (!request) {
        throw new BackofficeApiError('not_found');
      }
      const event = {
        ...actor,
        action: 'RETENTION_DISCLOSE',
        targetType: 'ADMIN_APPROVAL_REQUEST',
        targetId: request.id,
        approvalRequestId: request.id,
      } as const;
      const now = await transactionNow(tx);
      let cause = disclosureRefusal(request, session.accountId, this.clock.now());
      if (!cause) {
        const used = await tx.adminApprovalRequest.updateMany({
          where: { id: request.id, status: 'APPROVED', consumedAt: null },
          data: { consumedAt: now },
        });
        cause = used.count === 1 ? null : 'already_opened';
      }
      if (cause) {
        return {
          refusedAuditEventId: await this.audit.record(tx, {
            ...event,
            result: 'DENIED',
            metadata: { cause },
          }),
          code: cause === 'not_requester' ? 'permission_denied' : 'conflict',
        };
      }
      const { reason, target } = disclosureContent(request);
      const auditEventId = await this.audit.record(tx, {
        ...event,
        result: 'SUCCEEDED',
        metadata: {
          accessReason: reason,
          targetType: target.type,
          targetCount: target.ids.length,
          includeExport: request.retentionIncludeExport,
        },
      });
      const opened = await this.openedTargets(tx, session.accountId, now);
      return {
        opening: { request, auditEventId, openedAt: now, bulk: opened > BULK_TARGET_VIEW_LIMIT },
      };
    });
    if ('opening' in verdict && verdict.opening.bulk) {
      this.metrics.securityEvent('bulk_target_view');
    }
    return verdict;
  }

  /** Targets this operator opened in the last hour, this opening included: one request may open many (OA-R12). */
  private async openedTargets(
    tx: BackofficeTransaction,
    accountId: string,
    now: Date,
  ): Promise<number> {
    const openings = await tx.adminAuditEvent.findMany({
      where: {
        actorAccountId: accountId,
        action: 'RETENTION_DISCLOSE',
        result: 'SUCCEEDED',
        occurredAt: { gt: addMs(now, -BULK_TARGET_VIEW_WINDOW_MS) },
      },
      select: { metadata: true },
    });
    return openings.reduce((sum, { metadata }) => {
      const count = (metadata as { targetCount?: unknown } | null)?.targetCount;
      return sum + (typeof count === 'number' ? count : 0);
    }, 0);
  }

  private async disclose(
    tx: BackofficeTransaction,
    retained: RetainedDataAccess,
    { request, auditEventId, openedAt }: Opening,
    requestId: string,
  ): Promise<RetentionDisclosureResponse> {
    const content = disclosureContent(request);
    const { type, ids } = content.target;
    const { identities, vaultObjects, vaultTargets } =
      type === 'RETAINED_IDENTITY'
        ? await this.openIdentities(tx, retained, ids, request.retentionIdentityItems)
        : await this.openVaultObjects(tx, retained, ids);
    const opened = new Set([
      ...identities.map((identity) => identity.retainedIdentityId),
      ...vaultObjects.map((object) => object.retainedVaultObjectId),
    ]);
    const unavailable = ids.filter((id) => !opened.has(id));
    if (unavailable.length > 0) {
      this.logger.event('warn', 'backoffice_retained_targets_unavailable', {
        requestId,
        approvalRequestId: request.id,
        targets: unavailable.length,
      });
    }
    await tx.retentionAccessLog.createMany({
      data: accessLogRows({
        request: {
          id: request.id,
          targetType: databaseTargetType(type),
          reason: content.reason,
        },
        auditEventId,
        targets: ids.map((id) => ({
          id,
          result: !opened.has(id) ? 'DENIED' : content.includeExport ? 'EXPORTED' : 'DISCLOSED',
        })),
        vaultTargets,
        disclosedItems: content.identityItems,
        now: await transactionNow(tx),
      }),
    });
    return {
      requestId: request.id,
      openedAt: openedAt.toISOString(),
      openedByAccountId: request.requestedByAccountId,
      includeExport: content.includeExport,
      identities,
      vaultObjects,
      unavailable: unavailable.map((id) => ({ type, id })),
    };
  }

  private async openIdentities(
    tx: BackofficeTransaction,
    retained: RetainedDataAccess,
    ids: readonly string[],
    requestedItems: readonly string[],
  ) {
    const items = requestedItems.map((item) => retainedIdentityItemSchema.parse(item));
    const rows = await tx.retainedIdentity.findMany({
      where: { id: { in: [...ids] } },
      orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, encryptedIdentifierPayload: true },
    });
    const identities = rows.flatMap((row) => {
      const opened = attempt(() =>
        openIdentity(retained.openKeyrings, row.encryptedIdentifierPayload, items),
      );
      return opened ? [{ retainedIdentityId: row.id, ...opened }] : [];
    });
    return { identities, vaultObjects: [], vaultTargets: new Map() };
  }

  private async openVaultObjects(
    tx: BackofficeTransaction,
    retained: RetainedDataAccess,
    ids: readonly string[],
  ) {
    const rows = await tx.retainedVaultObject.findMany({
      where: { id: { in: [...ids] } },
      orderBy: [{ retainedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        target: true,
        retainedAt: true,
        payloadSchemaVersion: true,
        encryptedPayload: true,
        aad: true,
      },
    });
    const vaultObjects = rows.flatMap((row) => {
      const payload = attempt(() => openVaultObject(retained.openKeyrings, row));
      return payload
        ? [
            {
              retainedVaultObjectId: row.id,
              target: row.target,
              retainedAt: row.retainedAt.toISOString(),
              payloadSchemaVersion: row.payloadSchemaVersion,
              payload,
            },
          ]
        : [];
    });
    return {
      identities: [],
      vaultObjects,
      vaultTargets: new Map(rows.map((row) => [row.id, row.target])),
    };
  }

  /** The approval is used and nothing was answered. If this row fails too, the timer records the opening as cut off. */
  private async recordFailure(
    session: AdminRequestSession,
    requestId: string,
    approvalRequestId: string,
  ): Promise<void> {
    try {
      const auditEventId = await this.prisma.$transaction((tx) =>
        this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          action: 'RETENTION_DISCLOSE',
          targetType: 'ADMIN_APPROVAL_REQUEST',
          targetId: approvalRequestId,
          approvalRequestId,
          result: 'FAILED',
          metadata: { cause: 'open_failed' },
        }),
      );
      await this.denials.pair(auditEventId);
    } catch (error) {
      this.logger.event('error', 'backoffice_disclosure_failure_unrecorded', {
        requestId,
        approvalRequestId,
        error: errorName(error),
      });
    }
  }
}

/** A target that does not open is reported as unavailable; why is not said, since the error can quote the plaintext. */
function attempt<T>(open: () => T): T | null {
  try {
    return open();
  } catch {
    return null;
  }
}
