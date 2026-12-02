import { describe, expect, it } from 'vitest';
import { legalDocumentResponseSchema } from '@repo/legal-contract';
import {
  isLocalDateString,
  isoDateTimeStringSchema,
  toDateOnlyString,
  toIsoDateTimeString,
} from '@repo/shared/date';

describe('date reference contract', () => {
  it('date primitives는 local/iso normalization과 guard를 유지한다', () => {
    expect(isLocalDateString('2026-05-09')).toBe(true);
    expect(isLocalDateString('2026/05/09')).toBe(false);
    expect(toDateOnlyString(new Date('2026-05-09T10:00:00.000Z'))).toBe('2026-05-09');
    expect(toIsoDateTimeString('2026-05-09T10:00:00.000Z')).toBe('2026-05-09T10:00:00.000Z');
  });

  // The Legal contract keeps its own copy of the ISO date-time rule (it depends on zod only; @repo/shared imports it,
  // so importing back would be a package cycle). Both must decide every sample alike.
  it('Legal contract의 ISO 시각 schema는 공유 isoDateTimeStringSchema와 같은 판정을 낸다', () => {
    const samples: Array<[string, boolean]> = [
      ['2026-05-09T10:00:00.000Z', true],
      ['2026-05-09T19:00:00+09:00', true],
      ['2026-05-09T10:00:00', false],
      ['2026-05-09', false],
      ['2026-13-40T99:00:00Z', false],
      ['not-a-date', false],
    ];
    const legalSchemas = {
      effectiveAt: legalDocumentResponseSchema.shape.effectiveAt,
      lastModifiedAt: legalDocumentResponseSchema.shape.lastModifiedAt,
    };

    for (const [value, valid] of samples) {
      expect([value, isoDateTimeStringSchema.safeParse(value).success]).toEqual([value, valid]);
      for (const [field, schema] of Object.entries(legalSchemas))
        expect([field, value, schema.safeParse(value).success]).toEqual([field, value, valid]);
    }
  });
});
