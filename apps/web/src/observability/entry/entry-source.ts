import type { EntryChannel, EntryPage, PromotionTags } from '@repo/product-metrics-contract';

// Where a visitor came from, read in the browser and turned into a name of a closed list there. The address, the click
// id of an ad and the browser's own name are read here and go no further. The types alone come from the contract, so its
// schemas stay out of the page's JavaScript.

/** A channel that is decided, or the tags of a link the service looks up. */
export type Arrival = Readonly<{ channel: EntryChannel } | { tags: PromotionTags }>;

const PAGES: ReadonlyArray<readonly [RegExp, EntryPage]> = [
  [/^\/$/, 'LANDING'],
  [/^\/signup$/, 'SIGNUP'],
  [/^\/login$/, 'LOGIN'],
  [/^\/notices(?:\/|$)/, 'NOTICE'],
  [/^\/(?:privacy|terms)(?:\/|$)/, 'LEGAL'],
  [/^\/support(?:\/faq(?:\/|$)|$)/, 'HELP'],
  [/^\/(?:find-email|password-reset)$/, 'OTHER'],
];

/** The kind of a page that opens without a login; null for a member's page and an address with no page. */
export function entryPageOf(pathname: string): EntryPage | null {
  return PAGES.find(([address]) => address.test(pathname))?.[1] ?? null;
}

const CHANNEL_HOSTS: ReadonlyArray<readonly [EntryChannel, readonly string[]]> = [
  [
    'SEARCH',
    [
      'search.naver.com',
      'search.daum.net',
      'bing.com',
      'duckduckgo.com',
      'search.yahoo.com',
      'com.google.android.googlequicksearchbox',
    ],
  ],
  [
    'SOCIAL',
    [
      'instagram.com',
      'facebook.com',
      'threads.com',
      'threads.net',
      'x.com',
      'twitter.com',
      't.co',
      'youtube.com',
      'tiktok.com',
      'com.instagram.android',
      'com.facebook.katana',
      'com.twitter.android',
      'com.google.android.youtube',
    ],
  ],
  [
    'COMMUNITY',
    ['everytime.kr', 'cafe.naver.com', 'cafe.daum.net', 'band.us', 'dcinside.com', 'reddit.com'],
  ],
  ['MESSENGER', ['kakao.com', 'line.me', 'discord.com', 'telegram.org', 'com.kakao.talk']],
];
/** Google searches under the domain of each country. Its other addresses, such as the mail, are no search. */
const GOOGLE_SEARCH = /^(?:www\.|m\.)?google\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/;

const isUnder = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function channelOfHost(host: string): EntryChannel {
  if (GOOGLE_SEARCH.test(host)) return 'SEARCH';
  return (
    CHANNEL_HOSTS.find(([, domains]) => domains.some((domain) => isUnder(host, domain)))?.[0] ??
    'OTHER'
  );
}

/** The host of the page the visitor came from; null for none, one that cannot be read and our own. */
function hostOf(referrer: string, ownHost: string): string | null {
  if (!URL.canParse(referrer)) return null;
  const { hostname } = new URL(referrer);
  return hostname === '' || isUnder(hostname, ownHost.replace(/^www\./, '')) ? null : hostname;
}

/** The rule of the contract's `promotionTagSchema`; a test holds the two together. */
export const isPromotionTag = (value: string) => /^[a-z0-9][a-z0-9_-]{0,39}$/.test(value);

const AD_CLICKS = ['gclid', 'gbraid', 'wbraid'];
const TAGS = ['utm_source', 'utm_medium', 'utm_campaign'];

/**
 * The first that is there decides: an ad click, the tags of a link, the address of the page before, the name of an app
 * that leaves the address out. Tags that are not three of the rule are OTHER and their value is not sent.
 */
export function readArrival({
  search,
  referrer,
  userAgent,
  ownHost,
}: {
  search: string;
  referrer: string;
  userAgent: string;
  ownHost: string;
}): Arrival {
  const query = new URLSearchParams(search);
  if (AD_CLICKS.some((name) => query.has(name))) return { channel: 'AD' };

  const tags = TAGS.map((name) => query.getAll(name));
  if (tags.some((values) => values.length > 0)) {
    const [source, medium, campaign] = tags.flatMap((values) =>
      values.length === 1 ? values.filter(isPromotionTag) : [],
    );
    return source !== undefined && medium !== undefined && campaign !== undefined
      ? { tags: { source, medium, campaign } }
      : { channel: 'OTHER' };
  }

  const host = hostOf(referrer, ownHost);
  if (host !== null) return { channel: channelOfHost(host) };
  // Of the apps, only KakaoTalk is known to say its name.
  return { channel: /\bKAKAOTALK\b/i.test(userAgent) ? 'MESSENGER' : 'UNKNOWN' };
}

/** A robot that says so in its browser name. The service has no other way to know one, and does not guess. */
export function isKnownRobot(userAgent: string): boolean {
  return /(?:bot|crawler|spider)[/;)-]|\bYeti\/|facebookexternalhit|HeadlessChrome|Chrome-Lighthouse|kakaotalk-scrap/i.test(
    userAgent,
  );
}
