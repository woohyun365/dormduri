import {
  backofficeFaqArticleDetailResponseSchema,
  backofficeFaqPublicationRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// Publishes a draft or takes a published article down.
export const POST = bffMutation({
  upstream: ({ articleId }) => `/faq/articles/${articleId}/publication`,
  params: ['articleId'],
  idShape: 'word',
  access: 'session',
  body: backofficeFaqPublicationRequestSchema,
  response: backofficeFaqArticleDetailResponseSchema,
});
