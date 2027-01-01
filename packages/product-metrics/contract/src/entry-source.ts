import { z } from 'zod';

/**
 * Where a visit or a signup came from, as names of closed lists. The address a browser came from, the click ids of an ad
 * and the tags of an unregistered link never leave this shape: they become a name first.
 */

export const entryChannelSchema = z.enum([
  'SEARCH',
  'SOCIAL',
  'COMMUNITY',
  'MESSENGER',
  'PRINT',
  'REFERRAL',
  'AD',
  'OTHER',
  'UNKNOWN',
]);
export type EntryChannel = z.infer<typeof entryChannelSchema>;

/** The kind of the first screen, not its address. */
export const entryPageSchema = z.enum([
  'LANDING',
  'SIGNUP',
  'LOGIN',
  'NOTICE',
  'LEGAL',
  'HELP',
  'OTHER',
]);
export type EntryPage = z.infer<typeof entryPageSchema>;

export const promotionLinkIdSchema = z.uuid();

export const entrySourceSchema = z.strictObject({
  channel: entryChannelSchema,
  entryPage: entryPageSchema,
  /** A registered promotion link, or null. */
  linkId: promotionLinkIdSchema.nullable(),
});
export type EntrySource = z.infer<typeof entrySourceSchema>;

export const UNKNOWN_ENTRY_SOURCE: EntrySource = Object.freeze({
  channel: 'UNKNOWN',
  entryPage: 'OTHER',
  linkId: null,
});

/** One tag of a promotion link (`utm_source`, `utm_medium`, `utm_campaign`). A registered link has all three. */
export const promotionTagSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/u);

export const promotionTagsSchema = z.strictObject({
  source: promotionTagSchema,
  medium: promotionTagSchema,
  campaign: promotionTagSchema,
});
export type PromotionTags = z.infer<typeof promotionTagsSchema>;

/** The cookie the Web BFF keeps the entry source in. It names no person and no browser. */
export const ENTRY_SOURCE_COOKIE_NAME = '__Host-entry-channel';
/** Counted from the Korean day the channel was decided on. */
export const ENTRY_SOURCE_COOKIE_DAYS = 7;

/** The signup request header that carries the entry source from the Web BFF to the user API. */
export const SIGNUP_SOURCE_HEADER = 'x-signup-source';

const NO_LINK = '-';

export function formatSignupSource({ channel, entryPage, linkId }: EntrySource): string {
  return [channel, entryPage, linkId ?? NO_LINK].join(';');
}

/** Any value that is not a well-formed header reads as an unknown source, so a signup never fails on it. */
export function parseSignupSource(value: unknown): EntrySource {
  if (typeof value !== 'string') return UNKNOWN_ENTRY_SOURCE;
  const [channel, entryPage, linkId, ...rest] = value.split(';');
  if (rest.length > 0) return UNKNOWN_ENTRY_SOURCE;
  const parsed = entrySourceSchema.safeParse({
    channel,
    entryPage,
    linkId: linkId === NO_LINK ? null : linkId,
  });
  return parsed.success ? parsed.data : UNKNOWN_ENTRY_SOURCE;
}
