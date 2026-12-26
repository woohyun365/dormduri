import {
  backofficeFaqArticleDetailResponseSchema,
  backofficeFaqArticleUpdateRequestSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A draft save over the version the editor read: the browser posts here, the backoffice API takes a PUT.
export const POST = bffMutation({
  upstream: ({ articleId }) => `/faq/articles/${articleId}`,
  upstreamMethod: 'PUT',
  params: ['articleId'],
  idShape: 'word',
  access: 'session',
  body: backofficeFaqArticleUpdateRequestSchema,
  response: backofficeFaqArticleDetailResponseSchema,
});
