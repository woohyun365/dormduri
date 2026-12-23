import {
  backofficeFaqArticleCreateRequestSchema,
  backofficeFaqArticleDetailResponseSchema,
} from '@repo/shared/backoffice';
import { bffMutation } from '@/bff/mutation-route';

// A new FAQ article, always a draft (backoffice-api README §13).
export const POST = bffMutation({
  upstream: '/faq/articles',
  access: 'session',
  body: backofficeFaqArticleCreateRequestSchema,
  response: backofficeFaqArticleDetailResponseSchema,
});
