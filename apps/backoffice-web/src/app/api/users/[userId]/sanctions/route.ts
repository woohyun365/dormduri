import {
  backofficeUserDetailQuerySchema,
  backofficeUserSanctionsResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// The measures of one member, read when the operator opens them. Each call leaves an audit row (operator-access.md OA-R12).
export const POST = bffMutation({
  upstream: ({ userId }) => `/users/${userId}/sanctions`,
  upstreamMethod: 'GET',
  params: ['userId'],
  access: 'session',
  body: backofficeUserDetailQuerySchema,
  response: backofficeUserSanctionsResponseSchema,
});
