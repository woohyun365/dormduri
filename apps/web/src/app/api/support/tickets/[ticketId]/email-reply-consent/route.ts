import { updateSupportTicketEmailReplyConsentResponseSchema } from '@repo/shared/support';
import type { NextRequest } from 'next/server';
import {
  encodeBffPathSegment,
  forwardValidatedBffRequest,
  resolveBffRouteParams,
  type BffRouteContext,
} from '@/app/api/_bff/forward';
import { refuseForeignOrigin } from '@/app/api/_bff/request-origin';

type SupportTicketRouteContext = BffRouteContext<{ ticketId: string }>;

// The member's cookie rides along, so a change asked from another site or origin is refused before it reaches the API.
export async function PATCH(request: NextRequest, context: SupportTicketRouteContext) {
  const refusal = refuseForeignOrigin(request);
  if (refusal) return refusal;

  const { ticketId } = await resolveBffRouteParams(context);
  return forwardValidatedBffRequest({
    request,
    operation: 'support.ticket.email_reply_consent_update',
    method: 'PATCH',
    path: `/api/support/tickets/${encodeBffPathSegment(ticketId)}/email-reply-consent`,
    authenticated: true,
    bodyMode: 'json',
    responseSchema: updateSupportTicketEmailReplyConsentResponseSchema,
  });
}
