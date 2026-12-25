import {
  nicknameEnforceRequestSchema,
  nicknameEnforceResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ userId }) => `/users/${userId}/nickname/enforce`,
  params: ['userId'],
  access: 'session',
  body: nicknameEnforceRequestSchema,
  response: nicknameEnforceResponseSchema,
});
