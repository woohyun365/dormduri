import {
  backofficeSupportTicketCommandResponseSchema,
  backofficeSupportTicketReplyRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ ticketId }) => `/support/tickets/${ticketId}/replies`,
  params: ['ticketId'],
  access: 'session',
  body: backofficeSupportTicketReplyRequestSchema,
  response: backofficeSupportTicketCommandResponseSchema,
});
