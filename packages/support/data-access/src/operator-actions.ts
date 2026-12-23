import type { Prisma } from '@repo/database/client';
import { SupportTicketStateError } from './ticket-state-error.js';
import {
  assertOperatorCanReplySupportTicket,
  assertOperatorCanResolveSupportTicket,
  nextStatusChangedAt,
  type OperatorReplyStatus,
  type OperatorResolveStatus,
} from './ticket-status.js';

export type SupportTicketWriteClient = Pick<
  Prisma.TransactionClient,
  'supportTicket' | 'supportTicketMessage'
>;

/**
 * The operator who acts, named by the audit row the caller wrote first in the same transaction. The member service
 * tables hold no operator account id.
 */
export interface OperatorTicketActor {
  readonly type: 'OPERATOR';
  readonly auditEventId: string;
}

/** The ticket after the write; the caller builds the member's notification from it. */
export interface OperatorTicketChange {
  readonly ticketId: string;
  readonly requesterUserId: string;
  readonly status: OperatorReplyStatus;
  readonly closedAt: Date | null;
  readonly statusChangedAt: Date;
}

interface OperatorTicketWrite {
  readonly ticketId: string;
  readonly actor: OperatorTicketActor;
  /** Database time of the caller's transaction. */
  readonly now: Date;
  /**
   * The `statusChangedAt` the operator read before acting. Every member message and every operator action moves it, so
   * another value refuses the write.
   */
  readonly expectedStatusChangedAt?: Date;
}

/**
 * Appends an operator's answer and moves the ticket to `status` in the caller's transaction. A ticket that another write
 * changed after this one read it is refused before the message is written.
 */
export async function replyToSupportTicket(
  tx: SupportTicketWriteClient,
  input: OperatorTicketWrite & { readonly body: string; readonly status: OperatorReplyStatus },
): Promise<OperatorTicketChange & { readonly messageId: string }> {
  const ticket = await readTicket(tx, input);
  assertOperatorCanReplySupportTicket(ticket.status);

  const change = await writeStatus(tx, ticket, {
    status: input.status,
    closedAt: input.status === 'WAITING_USER' ? null : input.now,
    lastMessageAt: input.now,
    now: input.now,
  });
  const message = await tx.supportTicketMessage.create({
    data: {
      ticketId: ticket.id,
      senderType: 'OPERATOR',
      operatorAuditEventId: input.actor.auditEventId,
      body: input.body,
      createdAt: input.now,
    },
    select: { id: true },
  });
  return { ...change, messageId: message.id };
}

/** Resolves or closes the ticket without a message, in the caller's transaction. */
export async function resolveSupportTicket(
  tx: SupportTicketWriteClient,
  input: OperatorTicketWrite & { readonly status: OperatorResolveStatus },
): Promise<OperatorTicketChange> {
  const ticket = await readTicket(tx, input);
  assertOperatorCanResolveSupportTicket(ticket.status, input.status);

  return writeStatus(tx, ticket, { status: input.status, closedAt: input.now, now: input.now });
}

const TICKET_STATE_SELECT = {
  id: true,
  requesterUserId: true,
  status: true,
  statusChangedAt: true,
} as const satisfies Prisma.SupportTicketSelect;

type TicketState = Prisma.SupportTicketGetPayload<{ select: typeof TICKET_STATE_SELECT }>;

async function readTicket(
  tx: SupportTicketWriteClient,
  {
    ticketId,
    expectedStatusChangedAt,
  }: Pick<OperatorTicketWrite, 'ticketId' | 'expectedStatusChangedAt'>,
): Promise<TicketState> {
  const ticket = await tx.supportTicket.findUnique({
    where: { id: ticketId },
    select: TICKET_STATE_SELECT,
  });
  if (!ticket) {
    throw new SupportTicketStateError('TICKET_NOT_FOUND');
  }
  if (
    expectedStatusChangedAt &&
    expectedStatusChangedAt.getTime() !== ticket.statusChangedAt.getTime()
  ) {
    throw new SupportTicketStateError('TICKET_ALREADY_HANDLED');
  }
  return ticket;
}

/**
 * Writes the status only while the row still holds the status and the stamp that were read. The status alone is not
 * enough: two answers that both leave WAITING_USER would both match it.
 */
async function writeStatus(
  tx: SupportTicketWriteClient,
  ticket: TicketState,
  next: {
    readonly status: OperatorReplyStatus;
    readonly closedAt: Date | null;
    readonly lastMessageAt?: Date;
    readonly now: Date;
  },
): Promise<OperatorTicketChange> {
  const statusChangedAt = nextStatusChangedAt(ticket.statusChangedAt, next.now);
  const written = await tx.supportTicket.updateMany({
    where: { id: ticket.id, status: ticket.status, statusChangedAt: ticket.statusChangedAt },
    data: {
      status: next.status,
      statusChangedAt,
      closedAt: next.closedAt,
      ...(next.lastMessageAt ? { lastMessageAt: next.lastMessageAt } : {}),
      updatedAt: next.now,
    },
  });
  if (written.count !== 1) {
    throw new SupportTicketStateError('TICKET_ALREADY_HANDLED');
  }
  return {
    ticketId: ticket.id,
    requesterUserId: ticket.requesterUserId,
    status: next.status,
    closedAt: next.closedAt,
    statusChangedAt,
  };
}
