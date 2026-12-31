import { promotionLinkResponseSchema } from '@repo/product-metrics-contract';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: ({ linkId }) => `/promotion-links/${linkId}/end`,
  params: ['linkId'],
  access: 'session',
  body: null,
  response: promotionLinkResponseSchema,
});
