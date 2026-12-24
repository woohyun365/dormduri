import type { SessionEndSignal } from '@repo/account-data-access';
import { SafetyStateError, startReportReview } from '@repo/safety-data-access';
import type {
  BackofficeReportCommandResponse,
  BackofficeReportDecisionRequest,
  BackofficeReportDetailResponse,
  BackofficeReportQueueQuery,
  BackofficeReportQueueResponse,
} from '@repo/shared/backoffice';
import { isRecentlyReauthenticated } from '../admin-identity/session/session-policy.js';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditMetadata,
} from '../audit/admin-audit-writer.js';
import type { TargetViewAudit } from '../audit/target-view-audit.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import type { Clock } from '../platform/time/clock.js';
import { applyReportDecision, restrictsAccount } from './report-decision.js';
import { readReportDetail, REPORT_DETAIL_SELECT } from './report-detail.js';
import {
  REPORT_QUEUE_ORDER,
  REPORT_QUEUE_SELECT,
  reportQueueWhere,
  serializeReportStage,
  toReportQueueResponse,
} from './report-queue.js';

/** One write to a report: who asks, which report, and what the audit row says of it. */
interface ReportCommand {
  readonly session: AdminRequestSession;
  readonly requestId: string;
  readonly reportId: string;
  readonly action: 'REPORT_REVIEW_START' | 'REPORT_DECIDE';
  readonly metadata: AuditMetadata | null;
}

/**
 * Member reports for operators (README §15): the queue, the recorded detail, the start of a review and the decision. A
 * write appends its audit row and does everything else in one Serializable transaction. A withdrawal is Serializable
 * too, so a decision and a withdrawal at the same moment see each other. A retry reads the report again: an operator
 * who lost the race gets `conflict` and writes nothing.
 */
export class ReportsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly targetViews: TargetViewAudit,
    private readonly clock: Clock,
    private readonly signals: {
      readonly sessionEnd: SessionEndSignal;
      /** Where the user API's notification dispatchers of this database listen. */
      readonly outboxChannel: string;
    },
  ) {}

  async queue(query: BackofficeReportQueueQuery): Promise<BackofficeReportQueueResponse> {
    const rows = await this.prisma.reportCase.findMany({
      where: reportQueueWhere(query),
      orderBy: [...REPORT_QUEUE_ORDER],
      take: query.limit + 1,
      select: REPORT_QUEUE_SELECT,
    });
    return toReportQueueResponse(rows, query.limit);
  }

  /** The report with the members' text, so the read is recorded in its transaction (operator-access.md OA-R12). */
  detail(
    session: AdminRequestSession,
    reportId: string,
    requestId: string,
  ): Promise<BackofficeReportDetailResponse> {
    return this.targetViews.open(this.prisma, async (tx, recordView) => {
      const report = await tx.reportCase.findUnique({
        where: { id: reportId },
        select: REPORT_DETAIL_SELECT,
      });
      if (!report) throw new BackofficeApiError('not_found');
      await recordView({
        actor: { ...session, requestId },
        targetType: 'REPORT_CASE',
        targetId: report.id,
        purpose: 'REPORT_REVIEW',
      });
      return readReportDetail(tx, report, await transactionNow(tx));
    });
  }

  startReview(
    session: AdminRequestSession,
    reportId: string,
    requestId: string,
  ): Promise<BackofficeReportCommandResponse> {
    return this.run(
      { session, requestId, reportId, action: 'REPORT_REVIEW_START', metadata: null },
      (tx, step) => startReportReview(tx, { reportCaseId: reportId, ...step }),
    );
  }

  /** A suspension and a permanent ban ask for a passkey re-authentication; the other decisions do not. */
  async decide(
    session: AdminRequestSession,
    reportId: string,
    decision: BackofficeReportDecisionRequest,
    requestId: string,
  ): Promise<BackofficeReportCommandResponse> {
    const sanction = decision.resolution === 'ACTION_TAKEN' ? decision.sanction : null;
    if (
      sanction &&
      restrictsAccount(sanction) &&
      !isRecentlyReauthenticated(session.reauthenticatedAt, this.clock.now())
    ) {
      throw new BackofficeApiError('reauthentication_required');
    }
    return this.run(
      {
        session,
        requestId,
        reportId,
        action: 'REPORT_DECIDE',
        metadata: decisionMetadata(decision),
      },
      async (tx, step) => {
        const report = await tx.reportCase.findUnique({
          where: { id: reportId },
          select: REPORT_DETAIL_SELECT,
        });
        if (!report) throw new BackofficeApiError('not_found');
        await applyReportDecision(tx, report, decision, {
          ...step,
          sessionEndSignal: this.signals.sessionEnd,
          outboxChannel: this.signals.outboxChannel,
        });
      },
    );
  }

  private async run(
    command: ReportCommand,
    write: (
      tx: BackofficeTransaction,
      step: { readonly operatorAuditEventId: string; readonly now: Date },
    ) => Promise<void>,
  ): Promise<BackofficeReportCommandResponse> {
    const { session, requestId, reportId, action, metadata } = command;
    const stage = await this.prisma
      .serializable(async (tx) => {
        const now = await transactionNow(tx);
        const operatorAuditEventId = await this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          action,
          targetType: 'REPORT_CASE',
          targetId: reportId,
          result: 'SUCCEEDED',
          metadata,
        });
        await write(tx, { operatorAuditEventId, now });
        return tx.reportCase.findUniqueOrThrow({
          where: { id: reportId },
          select: { status: true, reviewStartedAt: true, closedAt: true, resolution: true },
        });
      })
      .catch(refuseSafetyState);
    return { reportId, ...serializeReportStage(stage) };
  }
}

/** Fixed facts only: the text of the override reason stays on the sanction (operator-access.md OA-R7). */
function decisionMetadata(decision: BackofficeReportDecisionRequest): AuditMetadata {
  if (decision.resolution !== 'ACTION_TAKEN') return { resolution: decision.resolution };
  const { resolution, reason, sanction, hideReportedText } = decision;
  return {
    resolution,
    category: reason,
    sanction: sanction?.kind ?? null,
    severity: sanction && sanction.kind !== 'FEEDBACK' ? sanction.severity : null,
    hideReportedText,
  };
}

/** A report another operator handled first and a measure that reaches nothing any more are the same answer: `conflict`. */
function refuseSafetyState(error: unknown): never {
  if (error instanceof SafetyStateError) {
    throw new BackofficeApiError(
      error.code === 'REPORT_NOT_FOUND' ? 'not_found' : 'conflict',
      error.message,
    );
  }
  throw error;
}
