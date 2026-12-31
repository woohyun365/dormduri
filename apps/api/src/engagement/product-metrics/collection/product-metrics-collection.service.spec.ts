import {
  PRODUCT_METRICS_POLICY_ROWS,
  PRODUCT_METRICS_POLICY_TABLE,
} from '@repo/product-metrics-contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectionAnswerHoldsMs } from './collection-cache.policy.js';
import { ProductMetricsCollection } from './product-metrics-collection.service.js';

const NOON = new Date('2027-01-01T12:00:00+09:00');

function policy(effectiveDate: string, rows: readonly string[]) {
  return {
    id: effectiveDate,
    kind: 'PRIVACY_POLICY',
    version: effectiveDate,
    noticeClass: 'GENERAL',
    consentRequired: false,
    effectiveDate: new Date(`${effectiveDate}T00:00:00.000Z`),
    appliesUntil: null,
    publishedAt: new Date('2026-12-01T00:00:00.000Z'),
    withdrawnAt: null,
    contentSchemaVersion: 1,
    sections: [
      {
        type: 'table',
        caption: PRODUCT_METRICS_POLICY_TABLE,
        headers: ['항목', '보유기간'],
        rows: ['회원 정보', ...rows].map((name) => [name, '보유기간']),
      },
    ],
  };
}

describe('collectionAnswerHoldsMs', () => {
  it('keeps an answer for a minute and never past midnight in Korea', () => {
    expect(collectionAnswerHoldsMs(NOON)).toBe(60_000);
    expect(collectionAnswerHoldsMs(new Date('2027-01-01T23:59:50+09:00'))).toBe(10_000);
  });
});

describe('ProductMetricsCollection', () => {
  const rows = Object.values(PRODUCT_METRICS_POLICY_ROWS);
  const findMany = vi.fn();
  const getDatabaseNow = vi.fn();
  let collection: ProductMetricsCollection;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOON });
    findMany.mockReset().mockResolvedValue([policy('2027-01-01', rows)]);
    getDatabaseNow.mockReset().mockImplementation(() => Promise.resolve(new Date()));
    collection = new ProductMetricsCollection({
      getDatabaseNow,
      legalDocumentVersion: { findMany },
    } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers the first day of the version that has both rows, and reads it once a minute', async () => {
    await expect(
      Promise.all([collection.countingSince(), collection.countingSince()]),
    ).resolves.toEqual(['2027-01-01', '2027-01-01']);
    vi.advanceTimersByTime(59_999);
    await collection.countingSince();
    expect(findMany).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    findMany.mockResolvedValue([policy('2027-01-01', [])]);
    await expect(collection.countingSince()).resolves.toBeNull();
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed read', async () => {
    findMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(collection.countingSince()).rejects.toThrow('connection lost');
    await expect(collection.countingSince()).resolves.toBe('2027-01-01');
  });
});
