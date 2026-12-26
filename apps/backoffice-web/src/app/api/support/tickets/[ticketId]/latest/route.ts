import { backofficeSupportTicketDetailResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

/** The inquiry again, read by the screen on its own after `state` said it moved: a view, but no activity. */
export const POST = bffMutation({
  upstream: ({ ticketId }) => `/support/tickets/${ticketId}/latest`,
  upstreamMethod: 'GET',
  params: ['ticketId'],
  access: 'session',
  body: null,
  response: backofficeSupportTicketDetailResponseSchema,
  background: true,
});
