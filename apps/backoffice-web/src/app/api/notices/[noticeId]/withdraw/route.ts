import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticeRevisionRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ noticeId }) => `/notices/${noticeId}/withdraw`,
  params: ['noticeId'],
  access: 'session',
  body: backofficeNoticeRevisionRequestSchema,
  response: backofficeNoticeDetailResponseSchema,
});
