import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PRODUCT_METRICS_POLICY_ROWS,
  PRODUCT_METRICS_POLICY_TABLE,
} from '@repo/product-metrics-contract';
import { describe, expect, it, vi } from 'vitest';
import { findPrivacyPolicyRowsSince } from '#compliance/legal/queries/privacy-policy-retention-rows.query.js';

// The published policy turns the counting on by these names (docs/policies/operational-observability.md OO-R6), so a
// changed name on either side would stop it without an error.

const legalSeedDirectory = join(process.cwd(), 'prisma/seed-data/reference/legal');

function sectionsOf(draft: string): unknown {
  return (
    JSON.parse(readFileSync(join(legalSeedDirectory, draft), 'utf8')) as { sections: unknown }
  ).sections;
}

function sinceWith(draft: string) {
  const version = {
    id: draft,
    kind: 'PRIVACY_POLICY',
    version: '2027-01-01',
    noticeClass: 'SIGNIFICANT',
    consentRequired: false,
    effectiveDate: new Date('2027-01-01T00:00:00.000Z'),
    appliesUntil: null,
    publishedAt: new Date('2026-12-31T00:00:00.000Z'),
    withdrawnAt: null,
    contentSchemaVersion: 1,
    sections: sectionsOf(draft),
  };
  return findPrivacyPolicyRowsSince(
    { legalDocumentVersion: { findMany: vi.fn().mockResolvedValue([version]) } } as never,
    { caption: PRODUCT_METRICS_POLICY_TABLE, rows: Object.values(PRODUCT_METRICS_POLICY_ROWS) },
    new Date('2027-01-01T00:00:00+09:00'),
  );
}

describe('product metrics rows of the privacy policy', () => {
  it('finds both rows in the sixth revision and not in the one before it', async () => {
    await expect(sinceWith('privacy-policy-sixth-revision.draft.json')).resolves.toBe('2027-01-01');
    await expect(sinceWith('privacy-policy-fifth-revision.draft.json')).resolves.toBeNull();
  });
});
