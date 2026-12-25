import type { SupportTicketStatus } from '@repo/database/enums';
import { SupportTicketStateError } from './ticket-state-error.js';

/** What an operator's answer leaves the ticket in (docs/policies/support-communication.md SC-R1). */
export type OperatorReplyStatus = Extract<
  SupportTicketStatus,
  'WAITING_USER' | 'RESOLVED' | 'CLOSED'
>;
/** What an operator moves the ticket to without a message (SC-R1). */
export type OperatorResolveStatus = Extract<SupportTicketStatus, 'RESOLVED' | 'CLOSED'>;

// Statuses before RESOLVED or CLOSED. An open APPEAL ticket keeps a deleting account's identity
// (data-retention.md DR-R7).
export const OPEN_SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'WAITING_USER',
  'WAITING_OPERATOR',
] as const satisfies readonly SupportTicketStatus[];

/** The statuses in which the ticket waits for an operator; the member is not the one to answer. */
export const OPERATOR_WAITING_SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'WAITING_OPERATOR',
] as const satisfies readonly SupportTicketStatus[];

/**
 * A ticket whose next step is the member's closes after this many days without one. An appeal that waits for the member
 * does not: an operator decides it (SC-R2, closeIdleSupportTickets.sql).
 */
export const SUPPORT_TICKET_AUTO_CLOSE_DAYS = 14;
/** The statuses in which the ticket waits for the member. A member message moves it out of them. */
export const AUTO_CLOSE_SUPPORT_TICKET_STATUSES = [
  'WAITING_USER',
  'RESOLVED',
] as const satisfies readonly SupportTicketStatus[];

export function assertUserCanAppendSupportMessage(
  status: SupportTicketStatus,
): SupportTicketStatus {
  if (status === 'CLOSED') {
    throw new SupportTicketStateError('TICKET_CLOSED');
  }

  return 'WAITING_OPERATOR';
}

export function assertOperatorCanReplySupportTicket(status: SupportTicketStatus): void {
  if (status === 'CLOSED') {
    throw new SupportTicketStateError('TICKET_CLOSED');
  }
}

/** A resolved ticket can still be closed; resolving it again would tell the member nothing new. */
export function assertOperatorCanResolveSupportTicket(
  status: SupportTicketStatus,
  next: OperatorResolveStatus,
): void {
  if (status === 'CLOSED') {
    throw new SupportTicketStateError('TICKET_CLOSED');
  }
  if (status === next) {
    throw new SupportTicketStateError('TICKET_ALREADY_HANDLED');
  }
}

export function isTerminalSupportTicketStatus(status: SupportTicketStatus): boolean {
  return status === 'RESOLVED' || status === 'CLOSED';
}

/**
 * The time a status write stamps: `now`, or one millisecond after the stamp it replaces when the clock is not past it.
 * Every status write moves the stamp forward, so a writer that compares the stamp it read never matches a row that
 * was written since, even when the status is the same again.
 */
export function nextStatusChangedAt(previous: Date, now: Date): Date {
  return now.getTime() > previous.getTime() ? now : new Date(previous.getTime() + 1);
}
