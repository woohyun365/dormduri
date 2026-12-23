import {
  nicknameReviewDismissRequestSchema,
  nicknameReviewDismissResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ itemId }) => `/moderation/nickname-reviews/${itemId}/dismiss`,
  params: ['itemId'],
  access: 'session',
  body: nicknameReviewDismissRequestSchema,
  response: nicknameReviewDismissResponseSchema,
});
