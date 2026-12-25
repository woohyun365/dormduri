import {
  restrictedWithdrawalRequestSchema,
  restrictedWithdrawalStateSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ userId }) => `/users/${userId}/restricted-withdrawal`,
  params: ['userId'],
  access: 'session',
  body: restrictedWithdrawalRequestSchema,
  response: restrictedWithdrawalStateSchema,
});
