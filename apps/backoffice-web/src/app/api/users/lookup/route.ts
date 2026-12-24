import {
  backofficeUserDetailResponseSchema,
  backofficeUserLookupRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// Finds one member by the whole school email or nickname. Each call leaves an audit row (operator-access.md OA-R12).
export const POST = bffMutation({
  upstream: '/users/lookup',
  access: 'session',
  body: backofficeUserLookupRequestSchema,
  response: backofficeUserDetailResponseSchema,
});
