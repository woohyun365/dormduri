import type {
  BackofficeSupportTicketCommandResponse,
  BackofficeSupportTicketDetailResponse,
} from '@repo/shared/backoffice';

export type TicketDetail = BackofficeSupportTicketDetailResponse;
export type TicketMessage = TicketDetail['messages'][number];

/** Whether a `statusChangedAt` is after another; both are the database's times. */
export const isNewer = (statusChangedAt: string, than: string): boolean =>
  Date.parse(statusChangedAt) > Date.parse(than);

/** What this screen did since the page read the ticket: the last answer of the API and the replies sent. */
export interface TicketChange {
  readonly state: Pick<
    BackofficeSupportTicketCommandResponse,
    'status' | 'closedAt' | 'statusChangedAt'
  >;
  readonly sent: readonly TicketMessage[];
}

/** The change while it is newer than the page; a page read after it already holds it. */
export function pendingChange(
  detail: TicketDetail,
  change: TicketChange | null,
): TicketChange | null {
  return change && isNewer(change.state.statusChangedAt, detail.ticket.statusChangedAt)
    ? change
    : null;
}

/** The ticket as the screen shows it, without reading it again: each read is recorded as one more view (README §10). */
export function shownTicket(detail: TicketDetail, change: TicketChange | null): TicketDetail {
  const pending = pendingChange(detail, change);
  if (!pending) return detail;
  const messages = [...detail.messages, ...pending.sent];
  return {
    ticket: {
      ...detail.ticket,
      ...pending.state,
      lastMessageAt: pending.sent.at(-1)?.createdAt ?? detail.ticket.lastMessageAt,
    },
    messages,
  };
}
