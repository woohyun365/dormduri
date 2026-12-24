import {
  backofficeUserSessionEndRequestSchema,
  backofficeUserSessionEndResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ userId }) => `/users/${userId}/sessions/end`,
  params: ['userId'],
  access: 'session',
  body: backofficeUserSessionEndRequestSchema,
  response: backofficeUserSessionEndResponseSchema,
});
