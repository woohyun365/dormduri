import type {
  SupportTicketDetailResponse,
  SupportTicketListResponse,
  SupportTicketResponse,
} from '@repo/shared/support';
import type { InquiryDetail, InquiryMessage, InquiryRow } from './supportRows';
import { formatDay, formatDayAndTime, formatSince } from '../../ui/model/seoulTime';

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
    createdAt: formatDay(ticket.createdAt, now),
    emailReplyConsent: ticket.emailReplyConsent,
    messages: messages.map((message) => toMessage(message, now)),
    appealOf: appealOf(ticket),
    ...(ticket.appealDecision ? { decision: ticket.appealDecision.outcome } : {}),
  };
}
