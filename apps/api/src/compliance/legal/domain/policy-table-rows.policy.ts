import { legalDocumentSectionSchema } from '@repo/legal-contract';
import type { LegalVersionEntry } from './legal-version.js';

/** Rows of one table of a document: the table by its caption, a row by its first cell. */
export interface PolicyTableRows {
  readonly caption: string;
  readonly rows: readonly string[];
}

/**
 * Since when a document has said, without a break until the version in effect, that a table has all of these rows: the
 * effective date (KST) of the first version of that run, or null when the version in effect lacks one. The timeline is
 * the newest first and may hold versions that are not in effect yet.
 */
export function policyRowsSince(
  timeline: readonly Pick<LegalVersionEntry, 'status' | 'sections' | 'effectiveDate'>[],
  table: PolicyTableRows,
): string | null {
  const inEffect = timeline.filter(({ status }) => status !== 'scheduled');
  const missing = inEffect.findIndex(({ sections }) => !hasRows(sections, table));
  const run = missing === -1 ? inEffect : inEffect.slice(0, missing);
  return run.at(-1)?.effectiveDate ?? null;
}

function hasRows(sections: unknown, { caption, rows }: PolicyTableRows): boolean {
  const names = legalDocumentSectionSchema
    .array()
    .parse(sections)
    .flatMap((section) =>
      section.type === 'table' && section.caption === caption
        ? section.rows.map(([name]) => name)
        : [],
    );
  return rows.every((row) => names.includes(row));
}
