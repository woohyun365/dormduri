import type { Prisma } from '@repo/database/client';

type SupportTicketSubjectClient = Pick<Prisma.TransactionClient, 'supportTicket'>;

export type SupportTicketSubjectRef = { requesterUserId: string; ticketId: string };

/**
 * The titles of tickets their own requester asks about, by ticket id. A ticket of another member and a ticket that is gone
 * are left out. Notifications read it when they send a support notification and never store the title
 * (docs/policies/notification-inbox.md NI-R14). It takes the caller's client, so it joins the caller's transaction.
 */
export async function readOwnSupportTicketSubjects(
  client: SupportTicketSubjectClient,
  refs: readonly SupportTicketSubjectRef[],
): Promise<Map<string, string>> {
  if (refs.length === 0) {
    return new Map();
  }

  const rows = await client.supportTicket.findMany({
    where: { id: { in: [...new Set(refs.map((ref) => ref.ticketId))] } },
    select: { id: true, requesterUserId: true, subject: true },
  });
  const asked = new Set(refs.map((ref) => `${ref.requesterUserId} ${ref.ticketId}`));

  return new Map(
    rows
      .filter((row) => asked.has(`${row.requesterUserId} ${row.id}`))
      .map((row) => [row.id, row.subject]),
  );
}
