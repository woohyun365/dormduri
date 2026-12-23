import { retentionDecisionResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ requestId }) => `/retention/requests/${requestId}/cancel`,
  params: ['requestId'],
  access: 'session',
  body: null,
  response: retentionDecisionResponseSchema,
});
