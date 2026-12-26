import { describe, expect, it } from 'vitest';
import {
  appealPath,
  faqQuestionPath,
  measurePath,
  reportAppealPath,
  reportPath,
} from './servicePaths';

// Each report, measure and FAQ question has an address of its own (Owner OUX-Q25, OUX-Q27, OUX-Q28), and an appeal
// starts as an inquiry of the appeal kind about the record (docs/policies/incident-enforcement.md 이의 경로).
describe('servicePaths', () => {
  it('gives a report, a measure and a FAQ question their own pages', () => {
    expect(reportPath('r 1')).toBe('/account/records/reports/r%201');
    expect(measurePath('e/1')).toBe('/account/records/measures/e%2F1');
    expect(faqQuestionPath('f4')).toBe('/support/faq/f4');
  });

  it("starts an appeal against a report's result as REPORT_RESULT about that report", () => {
    const url = new URL(reportAppealPath('r3'), 'https://example.test');
    expect(url.pathname).toBe('/support/inquiries/new');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      category: 'APPEAL',
      appeal: 'REPORT_RESULT',
      related: 'r3',
    });
  });

  it.each(['SANCTION', 'TEMPORARY_RESTRICTION'] as const)(
    'starts an appeal of the kind %s against a measure about that measure',
    (kind) => {
      const url = new URL(appealPath('e3', kind), 'https://example.test');
      expect(url.pathname).toBe('/support/inquiries/new');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        category: 'APPEAL',
        appeal: kind,
        related: 'e3',
      });
    },
  );
});
