import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticePublishRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ noticeId }) => `/notices/${noticeId}/publish`,
  params: ['noticeId'],
  access: 'session',
  body: backofficeNoticePublishRequestSchema,
  response: backofficeNoticeDetailResponseSchema,
});
