import { backofficeSupportTicketDetailResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

/** The inquiry again, because the operator pressed refresh or the API refused what they sent. */
export const POST = bffMutation({
  upstream: ({ ticketId }) => `/support/tickets/${ticketId}`,
  upstreamMethod: 'GET',
  params: ['ticketId'],
  access: 'session',
  body: null,
  response: backofficeSupportTicketDetailResponseSchema,
});
