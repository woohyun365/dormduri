import {
  retentionRequestCreateSchema,
  retentionRequestDetailResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/retention/requests',
  access: 'session',
  body: retentionRequestCreateSchema,
  response: retentionRequestDetailResponseSchema,
});
