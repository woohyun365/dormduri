import type { SupportTicketCategory } from '@repo/database/enums';
import type { Prisma } from '@repo/database/client';
import { OPEN_SUPPORT_TICKET_STATUSES } from './ticket-status.js';

/** The ticket an operator names, and what it must be: the member's own, of that category, about that thing. */
export interface OpenSupportTicketQuery {
  readonly ticketId: string;
  readonly requesterUserId: string;
  readonly category: SupportTicketCategory;
  readonly relatedEntityId: string;
}

/** Whether the ticket is all of that and is neither resolved nor closed, read in the caller's transaction. */
export async function isOpenSupportTicket(
  tx: Pick<Prisma.TransactionClient, 'supportTicket'>,
  { ticketId, ...ticket }: OpenSupportTicketQuery,
): Promise<boolean> {
  const found = await tx.supportTicket.findFirst({
    where: { ...ticket, id: ticketId, status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] } },
    select: { id: true },
  });
  return found !== null;
}
