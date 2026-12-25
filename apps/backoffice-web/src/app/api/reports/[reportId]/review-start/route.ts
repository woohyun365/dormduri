import { backofficeReportCommandResponseSchema } from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ reportId }) => `/reports/${reportId}/review-start`,
  params: ['reportId'],
  idShape: 'word',
  access: 'session',
  body: null,
  response: backofficeReportCommandResponseSchema,
});
