import type { AdminAuditAction } from '@repo/database/enums';
import {
  notificationSourceEventKeys,
  writeNotification,
  type NotificationWriteInput,
} from '@repo/notifications-data-access';
import type {
  BackofficeSupportTicketCommandResponse,
  BackofficeSupportTicketDetailResponse,
  BackofficeSupportTicketQueueQuery,
  BackofficeSupportTicketQueueResponse,
  BackofficeSupportTicketReplyRequest,
  BackofficeSupportTicketResolveRequest,
} from '@repo/shared/backoffice';
import {
  replyToSupportTicket,
  resolveSupportTicket,
  SupportTicketStateError,
  type OperatorTicketActor,
  type OperatorTicketChange,
} from '@repo/support-data-access';
import { adminActor, type AdminAuditWriter } from '../audit/admin-audit-writer.js';
import type { TargetViewAudit } from '../audit/target-view-audit.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import {
  serializeQueueRow,
  SUPPORT_TICKET_QUEUE_SELECT,
  supportTicketQueueOrder,
  supportTicketQueueWhere,
  toSupportTicketQueueResponse,
} from './support-ticket-queue.js';

/** One write to a ticket: who asks, which ticket, and what the audit row says. */
interface TicketCommand {
  readonly session: AdminRequestSession;
  readonly requestId: string;
  readonly ticketId: string;
  readonly action: AdminAuditAction;
  /** The status the operator asked for. */
  readonly status: string;
}

interface TicketWrite<Change extends OperatorTicketChange> {
  /** The ticket library's write, by the operator the audit row names. */
  write(tx: BackofficeTransaction, actor: OperatorTicketActor, now: Date): Promise<Change>;
  notification(change: Change, now: Date): NotificationWriteInput;
}

/**
 * Support tickets for operators (README §10). A write appends its audit row, changes the ticket through
 * `@repo/support-data-access` and writes the member's notification in one Read Committed transaction. It is not
 * retried: a second operator who lost the race must see `conflict`, not answer the ticket again.
 */
export class SupportTicketsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly targetViews: TargetViewAudit,
    /** Where the user API's notification dispatchers of this database listen. */
    private readonly outboxChannel: string,
  ) {}

  async queue(
    query: BackofficeSupportTicketQueueQuery,
  ): Promise<BackofficeSupportTicketQueueResponse> {
    const rows = await this.prisma.supportTicket.findMany({
      where: supportTicketQueueWhere(query, await this.prisma.databaseNow()),
      orderBy: supportTicketQueueOrder(query.sort),
      take: query.limit + 1,
      select: SUPPORT_TICKET_QUEUE_SELECT,
    });
    return toSupportTicketQueueResponse(rows, query);
  }

  /** The thread with the member's text, so the read is recorded in its transaction (operator-access.md OA-R12). */
  detail(
    session: AdminRequestSession,
    ticketId: string,
    requestId: string,
  ): Promise<BackofficeSupportTicketDetailResponse> {
    return this.targetViews.open(this.prisma, async (tx, recordView) => {
      // The ticket before its messages: a message that arrives in between shows with the older state, never the
      // newer state without its message.
      const ticket = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        select: {
          ...SUPPORT_TICKET_QUEUE_SELECT,
          subject: true,
          requesterUserId: true,
          relatedEntityId: true,
          closedAt: true,
          statusChangedAt: true,
        },
      });
      if (!ticket) throw new BackofficeApiError('not_found');
      await recordView({
        actor: { ...session, requestId },
        targetType: 'SUPPORT_TICKET',
        targetId: ticket.id,
        purpose: ticket.category === 'APPEAL' ? 'APPEAL_REVIEW' : 'SUPPORT_HANDLING',
      });
      const messages = await tx.supportTicketMessage.findMany({
        where: { ticketId: ticket.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          senderType: true,
          operatorAuditEventId: true,
          body: true,
          createdAt: true,
        },
      });
      const operators = await operatorNames(
        tx,
        messages.flatMap(({ operatorAuditEventId }) => operatorAuditEventId ?? []),
      );
      return {
        ticket: {
          ...serializeQueueRow(ticket),
          subject: ticket.subject,
          requesterUserId: ticket.requesterUserId,
          relatedEntityId: ticket.relatedEntityId,
          closedAt: ticket.closedAt?.toISOString() ?? null,
          statusChangedAt: ticket.statusChangedAt.toISOString(),
        },
        messages: messages.map((message) => ({
          id: message.id,
          senderType: message.senderType,
          operatorDisplayName: operators.get(message.operatorAuditEventId ?? '') ?? null,
          body: message.body,
          createdAt: message.createdAt.toISOString(),
        })),
      };
    });
  }

  reply(
    session: AdminRequestSession,
    ticketId: string,
    input: BackofficeSupportTicketReplyRequest,
    requestId: string,
  ): Promise<BackofficeSupportTicketCommandResponse> {
    const { body, status } = input;
    const expectedStatusChangedAt = new Date(input.expectedStatusChangedAt);
    return this.run(
      { session, requestId, ticketId, action: 'SUPPORT_TICKET_REPLY', status },
      {
        write: (tx, actor, now) =>
          replyToSupportTicket(tx, {
            ticketId,
            actor,
            body,
            status,
            now,
            expectedStatusChangedAt,
          }),
        notification: (change, now) => ({
          kind: 'SUPPORT_TICKET_REPLIED',
          sourceEventKey: notificationSourceEventKeys.supportTicketReplied(change.messageId),
          payload: { status: change.status, occurredAt: now.toISOString() },
          ...addressedTo(change, now),
        }),
      },
    );
  }

  /** Resolves or closes the ticket without a message. */
  resolve(
    session: AdminRequestSession,
    ticketId: string,
    input: BackofficeSupportTicketResolveRequest,
    requestId: string,
  ): Promise<BackofficeSupportTicketCommandResponse> {
    const { status } = input;
    const expectedStatusChangedAt = new Date(input.expectedStatusChangedAt);
    const action = status === 'CLOSED' ? 'SUPPORT_TICKET_CLOSE' : 'SUPPORT_TICKET_RESOLVE';
    return this.run(
      { session, requestId, ticketId, action, status },
      {
        write: (tx, actor, now) =>
          resolveSupportTicket(tx, { ticketId, actor, status, now, expectedStatusChangedAt }),
        notification: (change, now) => ({
          kind: 'SUPPORT_TICKET_RESOLVED',
          sourceEventKey: notificationSourceEventKeys.supportTicketStatusChanged({
            ticketId,
            status,
            changedAt: change.statusChangedAt,
          }),
          payload: { status, occurredAt: now.toISOString() },
          ...addressedTo(change, now),
        }),
      },
    );
  }

  private async run<Change extends OperatorTicketChange>(
    command: TicketCommand,
    work: TicketWrite<Change>,
  ): Promise<BackofficeSupportTicketCommandResponse> {
    const change = await this.prisma
      .$transaction(async (tx) => {
        const now = await transactionNow(tx);
        const auditEventId = await this.audit.record(tx, {
          ...adminActor({ ...command.session, requestId: command.requestId }),
          action: command.action,
          targetType: 'SUPPORT_TICKET',
          targetId: command.ticketId,
          result: 'SUCCEEDED',
          metadata: { status: command.status },
        });
        const written = await work.write(tx, { type: 'OPERATOR', auditEventId }, now);
        await writeNotification(tx, work.notification(written, now), {
          outboxChannel: this.outboxChannel,
        });
        return written;
      })
      .catch(refuseTicketState);
    return {
      ticketId: change.ticketId,
      status: change.status,
      closedAt: change.closedAt?.toISOString() ?? null,
      statusChangedAt: change.statusChangedAt.toISOString(),
    };
  }
}

/** The notification goes to the member who wrote the ticket and opens it; no text of the ticket goes with it. */
function addressedTo(change: OperatorTicketChange, now: Date) {
  return {
    recipientUserId: change.requesterUserId,
    sender: { type: 'OPERATOR' },
    targetId: change.ticketId,
    occurredAt: now,
  } as const;
}

/**
 * A closed ticket, one another operator handled first and one that moved after the operator read it are the same answer:
 * `conflict`, nothing written.
 */
function refuseTicketState(error: unknown): never {
  if (error instanceof SupportTicketStateError) {
    throw new BackofficeApiError(
      error.code === 'TICKET_NOT_FOUND' ? 'not_found' : 'conflict',
      error.message,
    );
  }
  throw error;
}

/** Display names by the audit row of each operator message; a row the retention job erased has none. */
async function operatorNames(
  tx: BackofficeTransaction,
  auditEventIds: readonly string[],
): Promise<Map<string, string>> {
  if (auditEventIds.length === 0) return new Map();
  const events = await tx.adminAuditEvent.findMany({
    where: { id: { in: [...auditEventIds] } },
    select: { id: true, actorAccount: { select: { displayName: true } } },
  });
  return new Map(
    events.flatMap(({ id, actorAccount }) =>
      actorAccount ? [[id, actorAccount.displayName]] : [],
    ),
  );
}
