import {
  backofficeSupportTicketCommandResponseSchema,
  backofficeSupportTicketResolveRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ ticketId }) => `/support/tickets/${ticketId}/resolve`,
  params: ['ticketId'],
  access: 'session',
  body: backofficeSupportTicketResolveRequestSchema,
  response: backofficeSupportTicketCommandResponseSchema,
});
