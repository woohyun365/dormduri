import {
  moderationTermCreateRequestSchema,
  moderationTermWriteResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A new word: the API asks for a passkey, then checks every nickname again.
export const POST = bffMutation({
  upstream: '/moderation/terms',
  access: 'session',
  body: moderationTermCreateRequestSchema,
  response: moderationTermWriteResponseSchema,
});
