/**
 * - `TICKET_NOT_FOUND`: no ticket has this id.
 * - `TICKET_CLOSED`: a closed ticket takes no more messages and no status change.
 * - `TICKET_ALREADY_HANDLED`: the ticket is resolved already, or another write changed it after this one read it.
 */
export type SupportTicketStateErrorCode =
  'TICKET_NOT_FOUND' | 'TICKET_CLOSED' | 'TICKET_ALREADY_HANDLED';

/** A write the ticket's state refuses. Each app turns the code into its own HTTP answer. */
export class SupportTicketStateError extends Error {
  constructor(readonly code: SupportTicketStateErrorCode) {
    super(`support ticket write refused: ${code}`);
    this.name = 'SupportTicketStateError';
  }
}
