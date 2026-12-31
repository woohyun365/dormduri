import { LegalDocumentKind } from '@repo/legal-contract';
import { legalTimelineOf, toLegalVersion } from '../domain/legal-version.js';
import { policyRowsSince, type PolicyTableRows } from '../domain/policy-table-rows.policy.js';
import { findPublishedLegalVersions } from '../repositories/legal-document.repository.js';
import type { LegalCurrentVersionReadClient } from './legal-current-version.query.js';

/**
 * Since when the privacy policy in effect at `now` has had these rows (`policyRowsSince`). A module that may only process
 * something the policy discloses asks this.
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
  return policyRowsSince(legalTimelineOf(versions.map(toLegalVersion), now), table);
}
