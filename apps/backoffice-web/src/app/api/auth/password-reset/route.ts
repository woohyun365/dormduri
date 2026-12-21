import { passwordResetCompleteRequestSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/auth/password-reset',
  access: 'public',
  body: passwordResetCompleteRequestSchema,
  response: null,
});
