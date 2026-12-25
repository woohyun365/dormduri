import type { BackofficeSupportTicketDetailResponse } from '@repo/shared/backoffice';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';

/**
 * The thread as an operator reads it, the oldest message first. A mailed appeal is the member's message, so it names no
 * operator; its audit row does. The caller has read the ticket before, so a message that arrives in between shows with
 * the older state, and records the view in the same transaction.
 */
export async function readSupportTicketMessages(
  tx: BackofficeTransaction,
  ticketId: string,
): Promise<BackofficeSupportTicketDetailResponse['messages']> {
  const messages = await tx.supportTicketMessage.findMany({
    where: { ticketId },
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
    messages.flatMap(({ senderType, operatorAuditEventId }) =>
      senderType === 'OPERATOR' ? (operatorAuditEventId ?? []) : [],
    ),
  );
  return messages.map((message) => ({
    id: message.id,
    senderType: message.senderType,
    operatorDisplayName: operators.get(message.operatorAuditEventId ?? '') ?? null,
    body: message.body,
    createdAt: message.createdAt.toISOString(),
  }));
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
