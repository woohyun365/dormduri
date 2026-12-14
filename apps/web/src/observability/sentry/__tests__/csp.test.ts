import { describe, expect, it } from 'vitest';
import { buildSentryCsp } from '../csp';

const ENABLED_BUILD = {
  NEXT_PUBLIC_SENTRY_ENABLED: '1',
  NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
  NEXT_PUBLIC_WEB_RELEASE: 'sha-1',
  NEXT_PUBLIC_SENTRY_DSN: 'https://public@o1.ingest.de.sentry.io/2',
};

describe('Sentry CSP', () => {
  it('켠 build는 DSN origin과 방문 통계 주소에만 연결을 연다', () => {
    expect(buildSentryCsp(ENABLED_BUILD)).toBe(
      "connect-src 'self' https://o1.ingest.de.sentry.io https://cloudflareinsights.com",
    );
  });

  it.each([
    ['Sentry를 끔', { NEXT_PUBLIC_SENTRY_ENABLED: '0' }],
    ['release evidence 승인이 없음', { NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED: undefined }],
    ['release가 없음', { NEXT_PUBLIC_WEB_RELEASE: undefined }],
    ['개발 release', { NEXT_PUBLIC_WEB_RELEASE: 'development' }],
    ['DSN이 없음', { NEXT_PUBLIC_SENTRY_DSN: undefined }],
    ['https가 아닌 DSN', { NEXT_PUBLIC_SENTRY_DSN: 'http://public@sentry.example.com/1' }],
    ['주소가 아닌 DSN', { NEXT_PUBLIC_SENTRY_DSN: 'not-a-url' }],
  ])('%s build는 header를 두지 않는다', (_label, override) => {
    expect(buildSentryCsp({ ...ENABLED_BUILD, ...override })).toBeUndefined();
  });
});
