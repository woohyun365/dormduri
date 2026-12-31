import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as contract from '@repo/product-metrics-contract';

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { exports: Record<string, unknown>; dependencies: Record<string, string> };

describe('product metrics contract export surface', () => {
  it('package root 하나만 export하고 runtime 의존은 profile contract와 zod뿐이다', () => {
    expect(Object.keys(manifest.exports)).toEqual(['.']);
    expect(Object.keys(manifest.dependencies)).toEqual(['@repo/profile-contract', 'zod']);
  });

  it('두 API와 두 Web이 쓰는 목록·요청·응답·규칙을 내보낸다', () => {
    for (const name of [
      'PRODUCT_METRICS',
      'PRODUCT_METRICS_POLICY_ROWS',
      'PRODUCT_METRIC_COHORT_AXES',
      'entryChannelSchema',
      'entryPageSchema',
      'promotionTagsSchema',
      'ENTRY_SOURCE_COOKIE_NAME',
      'ENTRY_SOURCE_COOKIE_DAYS',
      'SIGNUP_SOURCE_HEADER',
      'formatSignupSource',
      'parseSignupSource',
      'entrySignalNotCountedReasonSchema',
      'entrySignalRequestSchema',
      'entrySignalResponseSchema',
      'weekStartOf',
      'weeksAfter',
      'productMetricRate',
      'productMetricsQuerySchema',
      'productMetricsResponseSchema',
      'createPromotionLinkRequestSchema',
      'promotionLinkResponseSchema',
      'promotionLinkListResponseSchema',
    ]) {
      expect([name, name in contract]).toEqual([name, true]);
    }
  });
});
