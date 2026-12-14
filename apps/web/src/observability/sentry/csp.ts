type SentryCspEnv = Readonly<Record<string, string | undefined>>;

/** Cloudflare Web Analytics sends the landing visit count here, so a `connect-src` must keep allowing it. */
const VISIT_ANALYTICS_ORIGIN = 'https://cloudflareinsights.com';

/**
 * The `Content-Security-Policy` of a build that sends to Sentry. A build without Sentry sets no policy here.
 * The Sentry source is the origin of the DSN, so it follows the region of the Sentry organization.
 */
export function buildSentryCsp(env: SentryCspEnv): string | undefined {
  if (
    env.NEXT_PUBLIC_SENTRY_ENABLED !== '1' ||
    env.NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED !== '1' ||
    !env.NEXT_PUBLIC_WEB_RELEASE ||
    env.NEXT_PUBLIC_WEB_RELEASE === 'development'
  ) {
    return undefined;
  }
  const dsn = env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return undefined;
  try {
    const url = new URL(dsn);
    if (url.protocol !== 'https:') return undefined;
    return `connect-src 'self' ${url.origin} ${VISIT_ANALYTICS_ORIGIN}`;
  } catch {
    return undefined;
  }
}
