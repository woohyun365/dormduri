import type { MarkNotificationTargetReadRequest } from '@repo/notifications-contract';
import type { EnforcementNotice, ReportDetail } from '@repo/safety-contract';
import type { SupportTicketDetailResponse } from '@repo/shared/support';

// What a page has shown of the thing it opened, as the newest time that its notifications can be from (NI-R19). A
// notification is written at the time of the change it tells, so one that the page does not show yet is later.
export type SeenTarget = MarkNotificationTargetReadRequest;

/** After every notification: a measure that was taken back tells the member nothing more. */
const NOTHING_LATER = '9999-12-31T23:59:59.999Z';

const newest = (times: readonly string[]) => times.reduce((a, b) => (a > b ? a : b));

/**
 * The inquiry with the answers on the page. The ticket's own time counts only once it is resolved or closed: the member's
 * follow-up moves it too, and an answer that came just before may not be on the page.
 */
export const seenInquiry = ({ ticket, messages }: SupportTicketDetailResponse): SeenTarget => ({
  target: { type: 'SUPPORT_TICKET', id: ticket.id },
  through: newest([
    ticket.createdAt,
    ...messages.filter(({ senderType }) => senderType !== 'USER').map(({ createdAt }) => createdAt),
    ...(ticket.closedAt === null ? [] : [ticket.closedAt]),
  ]),
});

export const seenReport = ({ id, receivedAt, closedAt }: ReportDetail): SeenTarget => ({
  target: { type: 'REPORT', id },
  through: closedAt ?? receivedAt,
});

/** The page says that a measure was taken back, not when. */
export const seenMeasure = ({ id, createdAt, closure }: EnforcementNotice): SeenTarget => ({
  target: { type: 'ENFORCEMENT', id },
  through: closure ? NOTHING_LATER : createdAt,
});
