import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticePublishedUpdateRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A change to a scheduled or live notice; the browser posts here, the backoffice API takes a PUT.
export const POST = bffMutation({
  upstream: ({ noticeId }) => `/notices/${noticeId}/published`,
  upstreamMethod: 'PUT',
  params: ['noticeId'],
  access: 'session',
  body: backofficeNoticePublishedUpdateRequestSchema,
  response: backofficeNoticeDetailResponseSchema,
});
