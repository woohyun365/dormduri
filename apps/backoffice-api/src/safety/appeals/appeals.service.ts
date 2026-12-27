import { randomUUID } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import { readMemberStanding } from '@repo/account-data-access';
import { notificationSourceEventKeys, writeNotification } from '@repo/notifications-data-access';
import { parseEnforcementNoticeId, toEnforcementNoticeId } from '@repo/safety-util';
import type {
  BackofficeAppealDecisionRequest,
  BackofficeAppealDecisionResponse,
  BackofficeAppealDetailResponse,
  BackofficeAppealQueueQuery,
  BackofficeAppealQueueResponse,
  BackofficeMailedAppealRequest,
  BackofficeMailedAppealResponse,
  MemberMeasure,
} from '@repo/shared/backoffice';
import {
  decideSupportAppeal,
  isMeasureAppeal,
  recordMailedMeasureAppeal,
} from '@repo/support-data-access';
import { isRecentlyReauthenticated } from '#operator/admin-identity/session/session-policy.js';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditMetadata,
} from '#operator/audit/admin-audit-writer.js';
import type { TargetViewAudit } from '#operator/audit/target-view-audit.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { Clock } from '#platform/time/clock.js';
import { refuseMeasure } from '../sanctions/measure-refusal.js';
import { readAppealed, readMemberMeasures } from '../sanctions/member-measures.js';
import {
  notifyMembers,
  type MemberNotice,
  type MemberSignals,
} from '../sanctions/member-notices.js';
import { readSupportTicketMessages } from '#engagement/support/support-ticket-messages.js';
import { refuseTicketState } from '#engagement/support/ticket-state.js';
import { applyAppealDecision } from './appeal-decision.js';
import {
  APPEAL_QUEUE_ORDER,
  APPEAL_QUEUE_SELECT,
  appealQueueWhere,
  serializeAppealRow,
  toAppealQueueResponse,
} from './appeal-queue.js';

const APPEAL_SELECT = {
  ...APPEAL_QUEUE_SELECT,
  category: true,
  subject: true,
  requesterUserId: true,
  relatedEntityId: true,
  closedAt: true,
  statusChangedAt: true,
  appealOutcome: true,
  appealDecidedAt: true,
} as const satisfies Prisma.SupportTicketSelect;

type AppealTicket = Prisma.SupportTicketGetPayload<{ select: typeof APPEAL_SELECT }>;

/**
 * Appeals for operators (README §17): the open ones, one with its thread and the measure it is about, and the final
 * decision. A decision appends its audit row, changes the measure, closes the appeal and writes the member's
 * notifications in one Serializable transaction. A retry does not decide twice: the request names the state the operator
 * read, so the second of two operators gets `conflict` and writes nothing.
 */
export class AppealsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly targetViews: TargetViewAudit,
    private readonly clock: Clock,
    private readonly signals: MemberSignals,
  ) {}

  async queue(query: BackofficeAppealQueueQuery): Promise<BackofficeAppealQueueResponse> {
    const rows = await this.prisma.supportTicket.findMany({
      where: appealQueueWhere(query),
      orderBy: [...APPEAL_QUEUE_ORDER],
      take: query.limit + 1,
      select: APPEAL_QUEUE_SELECT,
    });
    return toAppealQueueResponse(rows, query);
  }

  /** The member's text and the measure, so the read is recorded in its transaction (operator-access.md OA-R12). */
  detail(
    session: AdminRequestSession,
    ticketId: string,
    requestId: string,
  ): Promise<BackofficeAppealDetailResponse> {
    return this.targetViews.open(this.prisma, async (tx, recordView) => {
      const now = await transactionNow(tx);
      const appeal = await readAppeal(tx, ticketId);
      const response = {
        appeal: serializeAppeal(appeal),
        messages: await readSupportTicketMessages(tx, appeal.id),
        reportId: isMeasureAppeal(appeal) ? null : appeal.relatedEntityId,
        ...(await readAppealedMeasure(tx, appeal, now)),
      };
      await recordView({
        actor: { ...session, requestId },
        targetType: 'SUPPORT_TICKET',
        targetId: appeal.id,
        purpose: 'APPEAL_REVIEW',
      });
      return response;
    });
  }

  /**
   * Writes down an appeal a member sent by mail (incident-enforcement.md IE-R9), under the rules of one sent signed in:
   * their own measure, one appeal for each, and none against a measure that came from a decision. The address must be the
   * account's school email; it is compared and kept nowhere. The count and the insert meet in one Serializable
   * transaction, so of two appeals on a measure one gets `conflict` and writes nothing.
   */
  recordMailed(
    session: AdminRequestSession,
    { userId, measure, email, subject, body }: BackofficeMailedAppealRequest,
    requestId: string,
  ): Promise<BackofficeMailedAppealResponse> {
    return this.prisma.serializable(async (tx) => {
      const now = await transactionNow(tx);
      const ticketId = randomUUID();
      const operatorAuditEventId = await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: 'APPEAL_RECORD',
        targetType: 'SUPPORT_TICKET',
        targetId: ticketId,
        result: 'SUCCEEDED',
      });
      const member = await readMemberStanding(tx, userId, now);
      if (!member || !(await ownsMeasure(tx, userId, measure))) {
        throw new BackofficeApiError('not_found');
      }
      const appealed = await readAppealed(tx, userId);
      if (!member.ownsEmail(email) || appealed.some(({ measureId }) => measureId === measure.id)) {
        throw new BackofficeApiError(
          'conflict',
          'an appeal is written down once for each measure, sent from the school email of the account',
        );
      }
      const sanction = measure.record === 'SANCTION';
      await recordMailedMeasureAppeal(tx, {
        ticketId,
        requesterUserId: userId,
        appealCategory: sanction ? 'SANCTION' : 'TEMPORARY_RESTRICTION',
        enforcementNoticeId: toEnforcementNoticeId({
          type: sanction ? 'sanction' : 'content-measure',
          recordId: measure.id,
        }),
        subject,
        body,
        operatorAuditEventId,
        now,
      });
      await writeNotification(
        tx,
        {
          kind: 'SUPPORT_TICKET_CREATED',
          recipientUserId: userId,
          targetId: ticketId,
          sender: { type: 'SYSTEM' },
          sourceEventKey: notificationSourceEventKeys.supportTicketCreated(ticketId),
          payload: { status: 'OPEN', category: 'APPEAL', occurredAt: now.toISOString() },
          occurredAt: now,
        },
        { outboxChannel: this.signals.outboxChannel },
      );
      return { ticketId };
    });
  }

  /**
   * Revoking or replacing a sanction asks for a passkey re-authentication (operator-access.md OA-R4). Upholding a measure
   * and restoring a hidden text or a replaced nickname do not, as the direct restoration does not.
   */
  async decide(
    session: AdminRequestSession,
    ticketId: string,
    request: BackofficeAppealDecisionRequest,
    requestId: string,
  ): Promise<BackofficeAppealDecisionResponse> {
    const changesMeasure = request.decision === 'REVOKED' || request.decision === 'CHANGED';
    const reauthenticated = isRecentlyReauthenticated(session.reauthenticatedAt, this.clock.now());
    return this.prisma
      .serializable(async (tx) => {
        const now = await transactionNow(tx);
        const appeal = await readAppeal(tx, ticketId);
        const operatorAuditEventId = await this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          action: 'APPEAL_DECIDE',
          targetType: 'SUPPORT_TICKET',
          targetId: appeal.id,
          result: 'SUCCEEDED',
          metadata: decisionMetadata(request),
        });
        const { measure } = await readAppealedMeasure(tx, appeal, now);
        if (changesMeasure && measure?.record === 'SANCTION' && !reauthenticated) {
          throw new BackofficeApiError('reauthentication_required');
        }
        const { outcome, notices, nicknameRestore } = await applyAppealDecision(
          tx,
          request,
          measure,
          {
            operatorAuditEventId,
            now,
            sessionEndSignal: this.signals.sessionEnd,
          },
        );
        const change = await decideSupportAppeal(tx, {
          ticketId: appeal.id,
          actor: { type: 'OPERATOR', auditEventId: operatorAuditEventId },
          body: request.message,
          outcome,
          now,
          expectedStatusChangedAt: new Date(request.expectedStatusChangedAt),
        });
        const decidedAt = now.toISOString();
        const decision: MemberNotice = {
          kind: 'SUPPORT_APPEAL_RESOLVED',
          recipientUserId: appeal.requesterUserId,
          targetId: appeal.id,
          sourceEventKey: notificationSourceEventKeys.supportAppealDecided(appeal.id),
          payload: { outcome, occurredAt: decidedAt },
        };
        await notifyMembers(tx, [decision, ...notices], {
          now,
          outboxChannel: this.signals.outboxChannel,
        });
        return {
          ticketId: appeal.id,
          status: 'CLOSED' as const,
          closedAt: decidedAt,
          statusChangedAt: change.statusChangedAt.toISOString(),
          decision: { outcome, decidedAt },
          measure: (await readAppealedMeasure(tx, appeal, now)).measure,
          nicknameRestore: nicknameRestore ?? null,
        };
      })
      .catch(refuseTicketOrMeasure);
  }
}

async function ownsMeasure(
  tx: BackofficeTransaction,
  targetUserId: string,
  { record, id }: BackofficeMailedAppealRequest['measure'],
): Promise<boolean> {
  const query = { where: { id, targetUserId }, select: { id: true } } as const;
  const found =
    record === 'SANCTION'
      ? await tx.sanction.findFirst(query)
      : await tx.contentMeasure.findFirst(query);
  return found !== null;
}

async function readAppeal(tx: BackofficeTransaction, ticketId: string): Promise<AppealTicket> {
  const ticket = await tx.supportTicket.findUnique({
    where: { id: ticketId },
    select: APPEAL_SELECT,
  });
  if (ticket?.category !== 'APPEAL') throw new BackofficeApiError('not_found');
  return ticket;
}

function serializeAppeal(appeal: AppealTicket): BackofficeAppealDetailResponse['appeal'] {
  const { appealOutcome, appealDecidedAt } = appeal;
  return {
    ...serializeAppealRow(appeal),
    subject: appeal.subject,
    requesterUserId: appeal.requesterUserId,
    closedAt: appeal.closedAt?.toISOString() ?? null,
    statusChangedAt: appeal.statusChangedAt.toISOString(),
    decision:
      appealOutcome && appealDecidedAt
        ? { outcome: appealOutcome, decidedAt: appealDecidedAt.toISOString() }
        : null,
  };
}

/** The measure as the member's record shows it, so an operator sees the same facts on both screens. */
async function readAppealedMeasure(
  tx: BackofficeTransaction,
  appeal: AppealTicket,
  now: Date,
): Promise<Pick<BackofficeAppealDetailResponse, 'measure' | 'withdrawn' | 'participation'>> {
  const member = await readMemberStanding(tx, appeal.requesterUserId, now);
  const withdrawn = member?.withdrawn ?? true;
  const appealed =
    isMeasureAppeal(appeal) && appeal.relatedEntityId !== null
      ? parseEnforcementNoticeId(appeal.relatedEntityId)
      : null;
  if (!appealed) return { measure: null, withdrawn, participation: null };
  const { measures, participation } = await readMemberMeasures(
    tx,
    appeal.requesterUserId,
    { withdrawn },
    now,
  );
  const record: MemberMeasure['record'] =
    appealed.type === 'sanction' ? 'SANCTION' : 'CONTENT_MEASURE';
  const measure = measures.find((row) => row.record === record && row.id === appealed.recordId);
  return { measure: measure ?? null, withdrawn, participation };
}

/** Fixed facts only: the answer is in the thread and why stays on the measure (operator-access.md OA-R7). */
function decisionMetadata(request: BackofficeAppealDecisionRequest): AuditMetadata {
  if (request.decision !== 'CHANGED') return { decision: request.decision };
  const { kind, severity, reason } = request.measure;
  return { decision: request.decision, sanction: kind, severity, category: reason };
}

function refuseTicketOrMeasure(error: unknown): never {
  try {
    return refuseTicketState(error);
  } catch (refused) {
    return refuseMeasure(refused);
  }
}
