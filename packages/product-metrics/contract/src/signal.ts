import { z } from 'zod';
import {
  entryChannelSchema,
  entryPageSchema,
  entrySourceSchema,
  promotionLinkIdSchema,
  promotionTagsSchema,
} from './entry-source.js';
import { productMetricNameSchema } from './metrics.js';

/** What a browser that is not logged in may report. The other metrics are counted from the database. */
export const entrySignalActionSchema = productMetricNameSchema.extract([
  'visited',
  'signup_opened',
  'school_email_verified',
]);
export type EntrySignalAction = z.infer<typeof entrySignalActionSchema>;

/**
 * One signal. The source is either one that is decided (kept by the BFF from an earlier answer, or named by the browser),
 * or the tags of a link the service still has to look up. Tags that are not of a registered link count as OTHER and are
 * not kept.
 */
export const entrySignalRequestSchema = z.union([
  z.strictObject({
    action: entrySignalActionSchema,
    entryPage: entryPageSchema,
    channel: entryChannelSchema,
    linkId: promotionLinkIdSchema.nullable(),
  }),
  z.strictObject({
    action: entrySignalActionSchema,
    entryPage: entryPageSchema,
    tags: promotionTagsSchema,
  }),
]);
export type EntrySignalRequest = z.infer<typeof entrySignalRequestSchema>;

/**
 * Why a signal was not counted. NOT_COUNTING: the privacy policy in effect does not let the service count, so the BFF
 * sets no cookie. FAILED: this one could not be counted and says nothing about the next, so the BFF leaves its cookie as
 * it is and the browser may send the same signal again.
 */
export const entrySignalNotCountedReasonSchema = z.enum(['NOT_COUNTING', 'FAILED']);
export type EntrySignalNotCountedReason = z.infer<typeof entrySignalNotCountedReasonSchema>;

export const entrySignalResponseSchema = z.discriminatedUnion('counted', [
  z.strictObject({ counted: z.literal(false), reason: entrySignalNotCountedReasonSchema }),
  z.strictObject({
    counted: z.literal(true),
    /** The Korean day it was counted on. */
    day: z.iso.date(),
    source: entrySourceSchema,
  }),
]);
export type EntrySignalResponse = z.infer<typeof entrySignalResponseSchema>;
