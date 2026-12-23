import type { Metadata } from 'next';
import linkPreview from './link-preview.jpg';

const DEFAULT_PUBLIC_SITE_URL = 'http://localhost:3000';

export type PublicMetadataEnv = Partial<Record<string, string | undefined>>;

export const SITE_NAME = '돔두리';
export const ROOT_DESCRIPTION = '강원대학교 기숙사 입주생을 위한 독립 운영 룸메이트 찾기 서비스';
// Tab titles read the service name first, `돔두리 | <page>` (Owner 2026-10-28, #706): the root template
// gives every route that form. The landing sits in the root segment, where the template does not apply,
// so it spells the same form out; its share title is the same.
export const LANDING_PAGE_TITLE = '강원대 룸메이트 찾기';
export const LANDING_TITLE = `${SITE_NAME} | ${LANDING_PAGE_TITLE}`;
export const LANDING_DESCRIPTION =
  '돔두리는 강원대학교 기숙사 입주생이 생활패턴과 기숙사 조건을 확인하고 룸메이트 후보를 찾아보는 독립 운영 서비스입니다.';

// The landing's link preview card (KakaoTalk, X and other messengers): the logo mark and the name on the
// landing's night room, a 1200×630 JPEG (Owner 2026-11-04). It is not named by the Next file convention
// (opengraph-image), so only the landing carries it. Make the image again when the logo or the landing
// background changes.
export const LANDING_PREVIEW_IMAGE_ALT = '돔두리 로고와 이름, 밤의 기숙사 방 그림';

export const PUBLIC_SITEMAP_ROUTES = [
  { pathname: '/', changeFrequency: 'weekly', priority: 1 },
  { pathname: '/login', changeFrequency: 'monthly', priority: 0.4 },
  { pathname: '/signup', changeFrequency: 'monthly', priority: 0.5 },
  { pathname: '/terms', changeFrequency: 'monthly', priority: 0.3 },
  { pathname: '/privacy', changeFrequency: 'monthly', priority: 0.3 },
] as const;

function readPublicSiteUrl(rawEnv: PublicMetadataEnv): string {
  const value = rawEnv.NEXT_PUBLIC_APP_URL?.trim();
  return value && value.length > 0 ? value : DEFAULT_PUBLIC_SITE_URL;
}

export function resolvePublicSiteUrl(rawEnv: PublicMetadataEnv = process.env): URL {
  const rawSiteUrl = readPublicSiteUrl(rawEnv);

  try {
    const siteUrl = new URL(rawSiteUrl);
    if (siteUrl.protocol !== 'http:' && siteUrl.protocol !== 'https:') {
      return new URL(DEFAULT_PUBLIC_SITE_URL);
    }

    siteUrl.pathname = '/';
    siteUrl.search = '';
    siteUrl.hash = '';
    return siteUrl;
  } catch {
    return new URL(DEFAULT_PUBLIC_SITE_URL);
  }
}

export function createPublicUrl(pathname: string, rawEnv: PublicMetadataEnv = process.env): string {
  return new URL(pathname, resolvePublicSiteUrl(rawEnv)).toString();
}

export function createRootMetadata(rawEnv: PublicMetadataEnv = process.env): Metadata {
  return {
    metadataBase: resolvePublicSiteUrl(rawEnv),
    title: {
      default: SITE_NAME,
      template: `${SITE_NAME} | %s`,
    },
    description: ROOT_DESCRIPTION,
    applicationName: SITE_NAME,
    creator: SITE_NAME,
    publisher: SITE_NAME,
    // The tab icon is app/icon.png, the service's own mark (the landing's logo), by the Next file
    // convention; the school emblem is not the service's mark (#143, Owner 2026-10-27).
    // Chrome on iPhone would otherwise turn an address the app shows (settings, sign-up) into a mail link (#1456).
    formatDetection: {
      telephone: false,
      email: false,
    },
  };
}

export function createLandingMetadata(rawEnv: PublicMetadataEnv = process.env): Metadata {
  const previewImage = {
    url: createPublicUrl(linkPreview.src, rawEnv),
    width: linkPreview.width,
    height: linkPreview.height,
    alt: LANDING_PREVIEW_IMAGE_ALT,
  };
  return {
    title: { absolute: LANDING_TITLE },
    description: LANDING_DESCRIPTION,
    alternates: {
      canonical: '/',
    },
    openGraph: {
      title: LANDING_TITLE,
      description: LANDING_DESCRIPTION,
      url: '/',
      siteName: SITE_NAME,
      locale: 'ko_KR',
      type: 'website',
      images: [{ ...previewImage, type: 'image/jpeg' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: LANDING_TITLE,
      description: LANDING_DESCRIPTION,
      images: [previewImage],
    },
  };
}
