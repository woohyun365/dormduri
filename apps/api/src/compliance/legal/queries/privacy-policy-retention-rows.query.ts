import { legalDocumentSectionSchema, LegalDocumentKind } from '@repo/legal-contract';
import { legalTimelineOf, toLegalVersion } from '../domain/legal-version.js';
import { findPublishedLegalVersions } from '../repositories/legal-document.repository.js';
import type { LegalCurrentVersionReadClient } from './legal-current-version.query.js';

/** Rows of one table of the policy: the table by its caption, a row by its first cell. */
export interface PolicyTableRows {
  readonly caption: string;
  readonly rows: readonly string[];
}

/**
 * Since when the privacy policy has said, without a break until the version in effect at `now`, that a table has all of
 * these rows: the effective date (KST) of the first version of that run, or null when the version in effect lacks one.
 * A module that may only process something the policy discloses asks this.
 */
export async function findPrivacyPolicyRowsSince(
  client: LegalCurrentVersionReadClient,
  table: PolicyTableRows,
  now: Date,
): Promise<string | null> {
  const versions = await findPublishedLegalVersions(
    client,
    [LegalDocumentKind.PRIVACY_POLICY],
    now,
  );
  // Newest first.
  const inEffect = legalTimelineOf(versions.map(toLegalVersion), now).filter(
    ({ status }) => status !== 'scheduled',
  );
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
