import { z } from 'zod';
import { entryChannelSchema, promotionLinkIdSchema, promotionTagsSchema } from './entry-source.js';

/** The backoffice list of promotion links. A link names no member. */

const isoDateTimeSchema = z.iso.datetime({ offset: true });
const countSchema = z.number().int().nonnegative();

/** The screens a promotion link can open. */
export const promotionLinkPageSchema = z.enum(['LANDING', 'SIGNUP']);
export type PromotionLinkPage = z.infer<typeof promotionLinkPageSchema>;

export const PROMOTION_LINK_NAME_MAX_LENGTH = 60;

/** An operator chooses the channel, so it is never the one that means "not known". */
export const promotionLinkChannelSchema = entryChannelSchema.exclude(['UNKNOWN']);

export const createPromotionLinkRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(PROMOTION_LINK_NAME_MAX_LENGTH),
  channel: promotionLinkChannelSchema,
  page: promotionLinkPageSchema,
  tags: promotionTagsSchema,
});
export type CreatePromotionLinkRequest = z.infer<typeof createPromotionLinkRequestSchema>;

export const promotionLinkSchema = z.strictObject({
  id: promotionLinkIdSchema,
  name: z.string(),
  channel: promotionLinkChannelSchema,
  page: promotionLinkPageSchema,
  tags: promotionTagsSchema,
  createdAt: isoDateTimeSchema,
  /** An ended link still counts the visits that arrive with it. */
  endedAt: isoDateTimeSchema.nullable(),
});
export type PromotionLink = z.infer<typeof promotionLinkSchema>;

/** Both counts of a link are the sums of the same ended days, the ones whose visits and signups were counted. */
export const promotionLinkListResponseSchema = z.strictObject({
  /** The ended days since the oldest link that were not, or since the counting began. */
  daysNotCounted: countSchema,
  links: z.array(
    z.strictObject({ link: promotionLinkSchema, visited: countSchema, signedUp: countSchema }),
  ),
});
export type PromotionLinkListResponse = z.infer<typeof promotionLinkListResponseSchema>;

export const promotionLinkResponseSchema = z.strictObject({ link: promotionLinkSchema });
export type PromotionLinkResponse = z.infer<typeof promotionLinkResponseSchema>;
