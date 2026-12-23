import { retentionDisclosureResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ requestId }) => `/retention/requests/${requestId}/open`,
  params: ['requestId'],
  access: 'session',
  body: null,
  response: retentionDisclosureResponseSchema,
});
