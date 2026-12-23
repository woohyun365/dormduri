import {
  retentionVaultObjectLookupRequestSchema,
  retentionVaultObjectLookupResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/retention/lookups/vault-objects',
  access: 'session',
  body: retentionVaultObjectLookupRequestSchema,
  response: retentionVaultObjectLookupResponseSchema,
});
