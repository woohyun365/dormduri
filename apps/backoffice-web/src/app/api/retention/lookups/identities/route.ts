import {
  retentionLookupRequestSchema,
  retentionLookupResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/retention/lookups/identities',
  access: 'session',
  body: retentionLookupRequestSchema,
  response: retentionLookupResponseSchema,
});
