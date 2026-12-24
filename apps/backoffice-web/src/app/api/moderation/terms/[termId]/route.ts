import {
  moderationTermUpdateRequestSchema,
  moderationTermWriteResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A change over the word the operator read: the browser posts here, the backoffice API takes a PUT and asks for a passkey.
export const POST = bffMutation({
  upstream: ({ termId }) => `/moderation/terms/${termId}`,
  upstreamMethod: 'PUT',
  params: ['termId'],
  access: 'session',
  body: moderationTermUpdateRequestSchema,
  response: moderationTermWriteResponseSchema,
});
