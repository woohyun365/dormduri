import { nicknameRecheckResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/moderation/nickname-reviews/recheck',
  access: 'session',
  body: null,
  response: nicknameRecheckResponseSchema,
});
