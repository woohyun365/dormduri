import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticeRevisionRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ noticeId }) => `/notices/${noticeId}/cancel-schedule`,
  params: ['noticeId'],
  access: 'session',
  body: backofficeNoticeRevisionRequestSchema,
  response: backofficeNoticeDetailResponseSchema,
});
