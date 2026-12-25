import {
  backofficeAppealDecisionRequestSchema,
  backofficeAppealDecisionResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ ticketId }) => `/appeals/${ticketId}/decision`,
  params: ['ticketId'],
  access: 'session',
  body: backofficeAppealDecisionRequestSchema,
  response: backofficeAppealDecisionResponseSchema,
});
