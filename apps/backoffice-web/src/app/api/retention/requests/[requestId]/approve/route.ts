import {
  retentionDecisionResponseSchema,
  retentionRequestApproveRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ requestId }) => `/retention/requests/${requestId}/approve`,
  params: ['requestId'],
  access: 'session',
  body: retentionRequestApproveRequestSchema,
  response: retentionDecisionResponseSchema,
});
