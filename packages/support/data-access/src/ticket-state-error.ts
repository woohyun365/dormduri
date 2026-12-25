/**
 * - `TICKET_NOT_FOUND`: no ticket has this id.
 * - `TICKET_CLOSED`: a closed ticket takes no more messages and no status change.
 * - `TICKET_ALREADY_HANDLED`: the ticket is resolved already, or another write changed it after this one read it.
 * - `APPEAL_NEEDS_DECISION`: an appeal against a measure ends with a decision only, not by an answer, a resolution or a
 *   close.
 * - `APPEAL_NOT_DECIDABLE`: the ticket is not an appeal against a measure.
 */
export type SupportTicketStateErrorCode =
  | 'TICKET_NOT_FOUND'
  | 'TICKET_CLOSED'
  | 'TICKET_ALREADY_HANDLED'
  | 'APPEAL_NEEDS_DECISION'
  | 'APPEAL_NOT_DECIDABLE';

/** A write the ticket's state refuses. Each app turns the code into its own HTTP answer. */
export class SupportTicketStateError extends Error {
  constructor(readonly code: SupportTicketStateErrorCode) {
    super(`support ticket write refused: ${code}`);
    this.name = 'SupportTicketStateError';
  }
}
