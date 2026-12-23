import {
  retentionDecisionResponseSchema,
  retentionRequestRejectRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ requestId }) => `/retention/requests/${requestId}/reject`,
  params: ['requestId'],
  access: 'session',
  body: retentionRequestRejectRequestSchema,
  response: retentionDecisionResponseSchema,
});
