import { measureCloseRequestSchema, measureCommandResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ measureId }) => `/content-measures/${measureId}/restore`,
  params: ['measureId'],
  idShape: 'word',
  access: 'session',
  body: measureCloseRequestSchema,
  response: measureCommandResponseSchema,
});
