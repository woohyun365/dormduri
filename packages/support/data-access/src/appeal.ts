import type { Prisma } from '@repo/database/client';
import type { SupportAppealCategory, SupportTicketCategory } from '@repo/database/enums';
import type { SupportTicketWriteClient } from './operator-actions.js';

/** The appeals against a measure on the member, each pointing at the member's own enforcement notice. */
export const MEASURE_APPEAL_CATEGORIES = [
  'SANCTION',
  'TEMPORARY_RESTRICTION',
] as const satisfies readonly SupportAppealCategory[];

/** Whether the ticket is such an appeal: only these end with a decision (docs/policies/incident-enforcement.md IE-R9). */
export function isMeasureAppeal(ticket: {
  readonly category: SupportTicketCategory;
  readonly appealCategory: SupportAppealCategory | null;
}): boolean {
  return (
    ticket.category === 'APPEAL' &&
    MEASURE_APPEAL_CATEGORIES.some((category) => category === ticket.appealCategory)
  );
}

/**
 * Whether the measure with this operator audit event came from the decision on one of the member's appeals. That decision
 * is final, so the measure takes no appeal of its own; one an operator put in place otherwise takes one.
 */
export async function cameFromAppealDecision(
  tx: Pick<Prisma.TransactionClient, 'supportTicket'>,
  measure: { readonly targetUserId: string; readonly operatorAuditEventId: string },
): Promise<boolean> {
  const appeal = await tx.supportTicket.findFirst({
    where: {
      requesterUserId: measure.targetUserId,
      appealOutcome: 'CHANGED',
      appealAuditEventId: measure.operatorAuditEventId,
    },
    select: { id: true },
  });
  return appeal !== null;
}

/** The member's appeals against their measures by enforcement notice id, the latest one where a measure has more. */
export async function readMeasureAppeals(
  tx: Pick<Prisma.TransactionClient, 'supportTicket'>,
  requesterUserId: string,
): Promise<ReadonlyMap<string, string>> {
  const tickets = await tx.supportTicket.findMany({
    where: {
      requesterUserId,
      category: 'APPEAL',
      appealCategory: { in: [...MEASURE_APPEAL_CATEGORIES] },
      relatedEntityId: { not: null },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, relatedEntityId: true },
  });
  return new Map(tickets.map(({ id, relatedEntityId }) => [relatedEntityId!, id]));
}

/**
 * Writes down an appeal the member sent by mail as their own first message, named by the operator's audit event. The
 * caller has checked that the measure is the member's and still takes an appeal, in the same Serializable transaction.
 * No mail follows the stored choice of mailed replies any more (SC-R5), so the ticket starts without it.
 */
export async function recordMailedMeasureAppeal(
  tx: SupportTicketWriteClient,
  input: {
    readonly ticketId: string;
    readonly requesterUserId: string;
    readonly appealCategory: (typeof MEASURE_APPEAL_CATEGORIES)[number];
    readonly enforcementNoticeId: string;
    readonly subject: string;
    readonly body: string;
    readonly operatorAuditEventId: string;
    readonly now: Date;
  },
): Promise<void> {
  const { now } = input;
  await tx.supportTicket.create({
    data: {
      id: input.ticketId,
      requesterUserId: input.requesterUserId,
      category: 'APPEAL',
      subject: input.subject,
      status: 'OPEN',
      relatedEntityId: input.enforcementNoticeId,
      appealCategory: input.appealCategory,
      emailReplyConsent: false,
      lastMessageAt: now,
      statusChangedAt: now,
      createdAt: now,
      updatedAt: now,
    },
    select: { id: true },
  });
  await tx.supportTicketMessage.create({
    data: {
      ticketId: input.ticketId,
      senderType: 'USER',
      senderUserId: input.requesterUserId,
      body: input.body,
      operatorAuditEventId: input.operatorAuditEventId,
      createdAt: now,
    },
    select: { id: true },
  });
}
