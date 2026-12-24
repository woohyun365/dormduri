import {
  backofficeCodeMailLookupRequestSchema,
  backofficeCodeMailLookupResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// The code requests of one address, also one that belongs to no member. Each call leaves an audit row (OA-R12).
export const POST = bffMutation({
  upstream: '/users/code-mail-lookup',
  access: 'session',
  body: backofficeCodeMailLookupRequestSchema,
  response: backofficeCodeMailLookupResponseSchema,
});
