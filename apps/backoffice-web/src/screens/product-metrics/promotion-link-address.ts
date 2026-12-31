import type { PromotionLink, PromotionLinkPage } from '@repo/product-metrics-contract';

/** The member site. A constant, not an env value: a printed link has to open the same site wherever it was made. */
const SITE_ORIGIN = 'https://dormduri.com';

const PAGE_PATHS: Record<PromotionLinkPage, string> = { LANDING: '/', SIGNUP: '/signup' };

export const PAGE_NAMES: Record<PromotionLinkPage, string> = { LANDING: '소개', SIGNUP: '가입' };

/** The source and the medium of each channel's links; the operator writes the campaign only. */
const CHANNEL_TAGS: Record<
  PromotionLink['channel'],
  { readonly source: string; readonly medium: string }
> = {
  COMMUNITY: { source: 'community', medium: 'post' },
  SOCIAL: { source: 'social', medium: 'post' },
  MESSENGER: { source: 'messenger', medium: 'chat' },
  PRINT: { source: 'poster', medium: 'print' },
  REFERRAL: { source: 'referral', medium: 'word' },
  AD: { source: 'ad', medium: 'paid' },
  SEARCH: { source: 'search', medium: 'organic' },
  OTHER: { source: 'other', medium: 'link' },
};
/** The channels a new link can have, the ones used most first. */
export const LINK_CHANNELS = Object.keys(CHANNEL_TAGS) as readonly PromotionLink['channel'][];

/** What the campaign field accepts, as its `pattern`. */
export const CAMPAIGN_PATTERN = '[a-z0-9][a-z0-9\\-]{0,39}';

export function linkTags(
  channel: PromotionLink['channel'],
  campaign: string,
): PromotionLink['tags'] {
  return { ...CHANNEL_TAGS[channel], campaign };
}

const tagPairs = ({ source, medium, campaign }: PromotionLink['tags']) => [
  ['utm_source', source],
  ['utm_medium', medium],
  ['utm_campaign', campaign],
];

/** The address to share. The visit is counted for the link by its three tags. */
export function linkAddress({ page, tags }: Pick<PromotionLink, 'page' | 'tags'>): string {
  const address = new URL(PAGE_PATHS[page], SITE_ORIGIN);
  address.search = new URLSearchParams(tagPairs(tags)).toString();
  return address.href;
}

/** `utm_source=poster · utm_medium=print · utm_campaign=dorm` */
export function tagsText(tags: PromotionLink['tags']): string {
  return tagPairs(tags)
    .map((pair) => pair.join('='))
    .join(' · ');
}
