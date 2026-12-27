import { backofficeSupportTicketStateResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

/** Whether an open inquiry moved: the screen asks on its own, and the answer holds nothing of the member. */
export const POST = bffMutation({
  upstream: ({ ticketId }) => `/support/tickets/${ticketId}/state`,
  upstreamMethod: 'GET',
  params: ['ticketId'],
  access: 'session',
  body: null,
  response: backofficeSupportTicketStateResponseSchema,
  background: true,
});
