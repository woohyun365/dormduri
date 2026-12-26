import {
  backofficeMailedAppealRequestSchema,
  backofficeMailedAppealResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/appeals',
  access: 'session',
  body: backofficeMailedAppealRequestSchema,
  response: backofficeMailedAppealResponseSchema,
});
