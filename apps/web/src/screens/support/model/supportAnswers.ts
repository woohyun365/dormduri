import type {
  SupportTicketDetailResponse,
  SupportTicketListResponse,
  SupportTicketResponse,
} from '@repo/shared/support';
import type { InquiryAnnouncement, InquiryDetail, InquiryMessage, InquiryRow } from './supportRows';
import { formatDayAndTime, formatSince } from '../../ui/model/seoulTime';
import { inquiryDetailCopy } from './supportCopy';

/** GET /api/support/tickets as the list's rows. */
export function toInquiryRows(
  items: SupportTicketListResponse['items'],
  now: Date,
): readonly InquiryRow[] {
  return items.map((ticket) => ({
    id: ticket.id,
    category: ticket.category,
    subject: ticket.subject,
    status: ticket.status,
    lastAt: formatSince(ticket.lastMessageAt, now),
  }));
}

function appealOf({ appealCategory, relatedEntityId }: SupportTicketResponse) {
  if (!appealCategory || !relatedEntityId) return null;
  return appealCategory === 'REPORT_RESULT' ? 'report' : 'measure';
}

function toMessage(
  message: SupportTicketDetailResponse['messages'][number],
  now: Date,
): InquiryMessage {
  return {
    id: message.id,
    sender: message.senderType,
    at: formatDayAndTime(message.createdAt, now),
    body: message.body,
  };
}

/** GET /api/support/tickets/:id as the page draws it. */
export function toInquiryDetail(
  { ticket, messages }: SupportTicketDetailResponse,
  now: Date,
): InquiryDetail {
  return {
    id: ticket.id,
    category: ticket.category,
    appealCategory: ticket.appealCategory,
    subject: ticket.subject,
    status: ticket.status,
    createdAt: formatDayAndTime(ticket.createdAt, now),
    emailReplyConsent: ticket.emailReplyConsent,
    messages: messages.map((message) => toMessage(message, now)),
    appealOf: appealOf(ticket),
    ...(ticket.appealDecision ? { decision: ticket.appealDecision.outcome } : {}),
  };
}

/**
 * What the operators did between two reads of one inquiry: in words, and their new answers. Null when nothing the member
 * has to hear of.
 */
export function inquiryNews(
  before: SupportTicketDetailResponse,
  now: SupportTicketDetailResponse,
): Omit<InquiryAnnouncement, 'id'> | null {
  const known = new Set(before.messages.map(({ id }) => id));
  const answerIds = now.messages
    .filter(({ id, senderType }) => senderType !== 'USER' && !known.has(id))
    .map(({ id }) => id);
  const { status } = now.ticket;
  const ended =
    status !== before.ticket.status && (status === 'RESOLVED' || status === 'CLOSED')
      ? inquiryDetailCopy.ended[status]
      : null;
  const text = [answerIds.length > 0 && inquiryDetailCopy.answered, ended]
    .filter(Boolean)
    .join(' ');
  return text ? { text, answerIds } : null;
}
