import type { Prisma } from '@repo/database/client';

type SupportTicketMailChoiceClient = Pick<Prisma.TransactionClient, 'supportTicket'>;

/**
 * Whether the requester takes mail about their own ticket now (docs/policies/support-communication.md SC-R5). A ticket of
 * another member and a ticket that is gone answer no. Only the user API reads the choice, right before a mail goes.
 */
export async function readOwnSupportTicketMailChoice(
  client: SupportTicketMailChoiceClient,
  ref: { requesterUserId: string; ticketId: string },
): Promise<boolean> {
  const ticket = await client.supportTicket.findFirst({
    where: { id: ref.ticketId, requesterUserId: ref.requesterUserId },
    select: { emailReplyConsent: true },
  });
  return ticket?.emailReplyConsent ?? false;
}
