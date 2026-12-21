import { passwordChangeRequestSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/auth/password',
  access: 'session',
  body: passwordChangeRequestSchema,
  response: null,
});
