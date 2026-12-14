import type { SupportTicketStatus } from '@repo/shared/support';
import { supportErrors } from '../errors/support.errors.js';

const CLOSED_STATUSES = new Set<SupportTicketStatus>(['CLOSED']);

// Statuses before RESOLVED or CLOSED. An open APPEAL ticket keeps a deleting account's identity
// (data-retention.md DR-R7).
export const OPEN_SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'WAITING_USER',
  'WAITING_OPERATOR',
] as const satisfies readonly SupportTicketStatus[];

export function assertUserCanAppendSupportMessage(
  status: SupportTicketStatus,
): SupportTicketStatus {
  if (CLOSED_STATUSES.has(status)) {
    throw supportErrors.ticketClosed();
  }

  return 'WAITING_OPERATOR';
}

export function assertOperatorCanReplySupportTicket(status: SupportTicketStatus): void {
  if (status === 'CLOSED') {
    throw supportErrors.ticketClosed();
  }
}

export function isTerminalSupportTicketStatus(status: SupportTicketStatus): boolean {
  return status === 'RESOLVED' || status === 'CLOSED';
}
