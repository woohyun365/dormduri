import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticeDraftCreateRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A new notice draft (backoffice-api README §9).
export const POST = bffMutation({
  upstream: '/notices',
  access: 'session',
  body: backofficeNoticeDraftCreateRequestSchema,
  response: backofficeNoticeDetailResponseSchema,
});
