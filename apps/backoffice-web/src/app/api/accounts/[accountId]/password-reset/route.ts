import { passwordResetIssuedResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ accountId }) => `/accounts/${accountId}/password-reset`,
  params: ['accountId'],
  access: 'session',
  body: null,
  response: passwordResetIssuedResponseSchema,
});
