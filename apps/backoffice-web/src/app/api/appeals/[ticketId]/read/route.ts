import { backofficeAppealDetailResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

/** The appeal again, because the operator asked for it. */
export const POST = bffMutation({
  upstream: ({ ticketId }) => `/appeals/${ticketId}`,
  upstreamMethod: 'GET',
  params: ['ticketId'],
  access: 'session',
  body: null,
  response: backofficeAppealDetailResponseSchema,
});
