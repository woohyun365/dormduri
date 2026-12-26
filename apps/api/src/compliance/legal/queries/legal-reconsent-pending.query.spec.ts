import { describe, expect, it, vi } from 'vitest';
import { readLegalReconsentSchedule } from './legal-reconsent-pending.query.js';

/** The instant a KST date starts, which is when a version of that date takes effect. */
const kstMidnight = (date: string) => new Date(`${date}T00:00:00.000+09:00`);

function version(id: string, consentRequired: boolean, effectiveDate: string) {
  return {
    id,
    kind: 'TERMS_OF_SERVICE',
    version: id,
    noticeClass: consentRequired ? 'GENERAL' : 'INITIAL',
    consentRequired,
    effectiveDate: new Date(`${effectiveDate}T00:00:00.000Z`),
    appliesUntil: null,
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    withdrawnAt: null,
    contentSchemaVersion: 1,
  };
}

async function scheduleOf(rows: ReturnType<typeof version>[], now: Date) {
  const findMany = vi.fn().mockResolvedValue(rows);
  return readLegalReconsentSchedule({ legalDocumentVersion: { findMany } } as never, now);
}

describe('readLegalReconsentSchedule', () => {
  const versions = [
    version('v5', true, '2026-05-01'),
    version('v4', true, '2026-04-01'),
    version('v3', true, '2026-03-01'),
    version('v2', true, '2026-02-01'),
    version('v1', false, '2026-01-01'),
  ];

  it('answers the latest effective time already passed and the earliest one still to come', async () => {
    await expect(scheduleOf(versions, kstMidnight('2026-03-15'))).resolves.toEqual({
      latestEffectiveAt: kstMidnight('2026-03-01'),
      nextEffectiveAt: kstMidnight('2026-04-01'),
    });
  });

  it('counts a version as in effect from the first instant of its KST date', async () => {
    const effectiveAt = kstMidnight('2026-04-01');

    await expect(scheduleOf(versions, new Date(effectiveAt.getTime() - 1))).resolves.toEqual({
      latestEffectiveAt: kstMidnight('2026-03-01'),
      nextEffectiveAt: effectiveAt,
    });
    await expect(scheduleOf(versions, effectiveAt)).resolves.toEqual({
      latestEffectiveAt: effectiveAt,
      nextEffectiveAt: kstMidnight('2026-05-01'),
    });
  });

  it('leaves out versions that do not ask for consent again', async () => {
    await expect(
      scheduleOf(
        [version('v2', false, '2026-04-01'), version('v1', false, '2026-01-01')],
        kstMidnight('2026-03-15'),
      ),
    ).resolves.toEqual({ latestEffectiveAt: null, nextEffectiveAt: null });
  });
});
