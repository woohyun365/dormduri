import type { Prisma } from '@repo/database/client';
import { parseEnforcementNoticeId } from '@repo/safety-util';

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

/**
 * Whether the decision on the member's own appeal goes by mail now (SC-R5). The one on a suspension or a permanent ban
 * always does: the account it is about may be closed to the member. Any other follows the choice kept on the ticket.
 */
export async function takesOwnAppealDecisionMail(
  client: Pick<Prisma.TransactionClient, 'supportTicket' | 'sanction'>,
  ref: { requesterUserId: string; ticketId: string },
): Promise<boolean> {
  const ticket = await client.supportTicket.findFirst({
    where: { id: ref.ticketId, requesterUserId: ref.requesterUserId },
    select: { emailReplyConsent: true, relatedEntityId: true },
  });
  if (!ticket) return false;
  if (ticket.emailReplyConsent) return true;

  const measure = ticket.relatedEntityId ? parseEnforcementNoticeId(ticket.relatedEntityId) : null;
  if (measure?.type !== 'sanction') return false;
  const restriction = await client.sanction.findFirst({
    where: {
      id: measure.recordId,
      targetUserId: ref.requesterUserId,
      kind: { in: ['SUSPENSION', 'PERMANENT_BAN'] },
    },
    select: { id: true },
  });
  return restriction !== null;
}
