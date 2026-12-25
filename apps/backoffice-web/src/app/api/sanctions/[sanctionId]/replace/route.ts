import {
  measureCommandResponseSchema,
  sanctionReplaceRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ sanctionId }) => `/sanctions/${sanctionId}/replace`,
  params: ['sanctionId'],
  idShape: 'word',
  access: 'session',
  body: sanctionReplaceRequestSchema,
  response: measureCommandResponseSchema,
});
