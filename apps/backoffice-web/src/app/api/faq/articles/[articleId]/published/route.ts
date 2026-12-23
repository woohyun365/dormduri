import {
  backofficeFaqArticleDetailResponseSchema,
  backofficeFaqArticleUpdateRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A change to an article members read now: the API asks for the publish permission and a passkey.
export const POST = bffMutation({
  upstream: ({ articleId }) => `/faq/articles/${articleId}/published`,
  upstreamMethod: 'PUT',
  params: ['articleId'],
  idShape: 'word',
  access: 'session',
  body: backofficeFaqArticleUpdateRequestSchema,
  response: backofficeFaqArticleDetailResponseSchema,
});
