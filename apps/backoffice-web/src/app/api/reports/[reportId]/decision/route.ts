import {
  backofficeReportCommandResponseSchema,
  backofficeReportDecisionRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ reportId }) => `/reports/${reportId}/decision`,
  params: ['reportId'],
  idShape: 'word',
  access: 'session',
  body: backofficeReportDecisionRequestSchema,
  response: backofficeReportCommandResponseSchema,
});
