import { measureCloseRequestSchema, measureCommandResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ sanctionId }) => `/sanctions/${sanctionId}/revoke`,
  params: ['sanctionId'],
  idShape: 'word',
  access: 'session',
  body: measureCloseRequestSchema,
  response: measureCommandResponseSchema,
});
