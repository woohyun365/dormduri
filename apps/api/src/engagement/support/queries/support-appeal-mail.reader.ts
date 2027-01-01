import type { Prisma } from '@repo/database/client';
import { parseEnforcementNoticeId } from '@repo/safety-util';

/**
 * Whether the decision on the member's own appeal goes by mail (docs/policies/support-communication.md SC-R5): only the one on
 * a suspension or a permanent ban, as the account it is about may be closed to the member. A ticket of another member and a
 * ticket that is gone answer no. Only the user API reads it, right before a mail goes.
 */
export async function takesOwnAppealDecisionMail(
  client: Pick<Prisma.TransactionClient, 'supportTicket' | 'sanction'>,
  ref: { requesterUserId: string; ticketId: string },
): Promise<boolean> {
  const ticket = await client.supportTicket.findFirst({
    where: { id: ref.ticketId, requesterUserId: ref.requesterUserId },
    select: { relatedEntityId: true },
  });
  const measure = ticket?.relatedEntityId ? parseEnforcementNoticeId(ticket.relatedEntityId) : null;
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
