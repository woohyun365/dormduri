import { directSanctionRequestSchema, measureCommandResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/sanctions',
  access: 'session',
  body: directSanctionRequestSchema,
  response: measureCommandResponseSchema,
});
