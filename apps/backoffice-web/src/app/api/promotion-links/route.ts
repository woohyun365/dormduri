import {
  createPromotionLinkRequestSchema,
  promotionLinkResponseSchema,
} from '@repo/product-metrics-contract';
import { bffMutation } from '@/bff/mutation-route';

export const POST = bffMutation({
  upstream: '/promotion-links',
  access: 'session',
  body: createPromotionLinkRequestSchema,
  response: promotionLinkResponseSchema,
});
