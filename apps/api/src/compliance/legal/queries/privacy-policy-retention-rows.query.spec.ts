import { describe, expect, it, vi } from 'vitest';
import { findPrivacyPolicyRowsSince } from './privacy-policy-retention-rows.query.js';

const TABLE = { caption: '보유기간', rows: ['가', '나'] };

function version(effectiveDate: string, names: readonly string[], caption = TABLE.caption) {
  return {
    id: effectiveDate,
    kind: 'PRIVACY_POLICY',
    version: effectiveDate,
    noticeClass: 'GENERAL',
    consentRequired: false,
    effectiveDate: new Date(`${effectiveDate}T00:00:00.000Z`),
    appliesUntil: null,
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    withdrawnAt: null,
    contentSchemaVersion: 1,
    sections: [
      { type: 'paragraph', text: '가 나' },
      { type: 'table', caption, headers: ['항목'], rows: ['회원', ...names].map((name) => [name]) },
    ],
  };
}

async function sinceAt(at: string, ...versions: ReturnType<typeof version>[]) {
  const findMany = vi.fn().mockResolvedValue(versions);
  return findPrivacyPolicyRowsSince(
    { legalDocumentVersion: { findMany } } as never,
    TABLE,
    new Date(at),
  );
}

describe('findPrivacyPolicyRowsSince', () => {
  it('answers the first version of the unbroken run up to the one in effect', async () => {
    await expect(
      sinceAt(
        '2026-06-01T00:00:00+09:00',
        version('2026-02-01', ['가', '나']),
        version('2026-03-01', []),
        version('2026-04-01', ['나', '가']),
        version('2026-05-01', ['가', '나', '다']),
      ),
    ).resolves.toBe('2026-04-01');
  });

  it('starts at midnight in Korea of the effective date', async () => {
    const versions = [version('2026-02-01', []), version('2026-03-01', ['가', '나'])];

    await expect(sinceAt('2026-02-28T23:59:59.999+09:00', ...versions)).resolves.toBeNull();
    await expect(sinceAt('2026-03-01T00:00:00+09:00', ...versions)).resolves.toBe('2026-03-01');
  });

  it('answers null when the version in effect lacks a row or has it in another table', async () => {
    const now = '2026-06-01T00:00:00+09:00';

    await expect(sinceAt(now)).resolves.toBeNull();
    await expect(sinceAt(now, version('2026-02-01', ['가']))).resolves.toBeNull();
    await expect(sinceAt(now, version('2026-02-01', ['가', '나'], '다른 표'))).resolves.toBeNull();
    await expect(
      sinceAt(now, version('2026-02-01', ['가', '나']), version('2026-05-01', ['가'])),
    ).resolves.toBeNull();
  });
});
