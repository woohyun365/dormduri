import type { SupportTicketCategory } from '@repo/database/enums';
import type { Prisma } from '@repo/database/client';
import { nextStatusChangedAt, OPEN_SUPPORT_TICKET_STATUSES } from './ticket-status.js';

type TicketClient = Pick<Prisma.TransactionClient, 'supportTicket'>;

/** What the tickets must be: the member's own, of that category, about that thing. */
export interface OpenSupportTicketsQuery {
  readonly requesterUserId: string;
  readonly category: SupportTicketCategory;
  readonly relatedEntityId: string;
}

const OPEN_TICKET_SELECT = {
  id: true,
  status: true,
  statusChangedAt: true,
} as const satisfies Prisma.SupportTicketSelect;

export type OpenSupportTicket = Prisma.SupportTicketGetPayload<{
  select: typeof OPEN_TICKET_SELECT;
}>;

/** The tickets that are all of that and are neither resolved nor closed, always in the same order. */
export function readOpenSupportTickets(
  tx: TicketClient,
  tickets: OpenSupportTicketsQuery,
): Promise<OpenSupportTicket[]> {
  return tx.supportTicket.findMany({
    where: { ...tickets, status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] } },
    orderBy: { id: 'asc' },
    select: OPEN_TICKET_SELECT,
  });
}

/**
 * Moves the stamp of the tickets and leaves their status, and returns the one stamp they all get: `now`, or just after the
 * latest stamp it replaces. A writer that read one of them before then finds another stamp and does not write. The caller
 * read them in this same Serializable transaction, so a ticket written meanwhile makes the transaction run again.
 */
export async function moveOpenSupportTickets(
  tx: TicketClient,
  tickets: readonly OpenSupportTicket[],
  now: Date,
): Promise<Date> {
  const statusChangedAt = tickets.reduce(
    (stamp, ticket) => nextStatusChangedAt(ticket.statusChangedAt, stamp),
    now,
  );
  await tx.supportTicket.updateMany({
    where: { id: { in: tickets.map(({ id }) => id) } },
    data: { statusChangedAt, updatedAt: now },
  });
  return statusChangedAt;
}
