import {
  backofficeAcademicGrantRequestSchema,
  backofficeAcademicGrantResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ userId }) => `/users/${userId}/academic-grants`,
  params: ['userId'],
  access: 'session',
  body: backofficeAcademicGrantRequestSchema,
  response: backofficeAcademicGrantResponseSchema,
});
