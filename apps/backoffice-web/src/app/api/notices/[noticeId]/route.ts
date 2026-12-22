import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticeDraftUpdateRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A draft save at the revision the editor read: the browser posts here, the backoffice API takes a PUT.
export const POST = bffMutation({
  upstream: ({ noticeId }) => `/notices/${noticeId}`,
  upstreamMethod: 'PUT',
  params: ['noticeId'],
  access: 'session',
  body: backofficeNoticeDraftUpdateRequestSchema,
  response: backofficeNoticeDetailResponseSchema,
});
