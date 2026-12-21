import type { NextRequest } from 'next/server';
import {
  encodeBffPathSegment,
  forwardBffRequest,
  resolveBffRouteParams,
  type BffRouteContext,
} from '@/app/api/_bff/forward';

type SupportTicketRouteContext = BffRouteContext<{ ticketId: string }>;

export async function PATCH(request: NextRequest, context: SupportTicketRouteContext) {
  const { ticketId } = await resolveBffRouteParams(context);
  return forwardBffRequest({
    request,
    operation: 'support.ticket.email_reply_consent_update',
    method: 'PATCH',
    path: `/api/support/tickets/${encodeBffPathSegment(ticketId)}/email-reply-consent`,
    authenticated: true,
    bodyMode: 'json',
  });
}
