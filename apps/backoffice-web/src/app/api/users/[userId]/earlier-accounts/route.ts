import {
  backofficeEarlierAccountsResponseSchema,
  backofficeUserDetailQuerySchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// The counted measures of the accounts a member had before. Each call leaves audit rows (operator-access.md OA-R12).
export const POST = bffMutation({
  upstream: ({ userId }) => `/users/${userId}/earlier-accounts`,
  upstreamMethod: 'GET',
  params: ['userId'],
  access: 'session',
  body: backofficeUserDetailQuerySchema,
  response: backofficeEarlierAccountsResponseSchema,
});
