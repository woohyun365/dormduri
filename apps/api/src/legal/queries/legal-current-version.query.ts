import type { LegalDocumentKind } from '@repo/legal-contract';
import type { Prisma } from '@repo/database/client';
import { currentLegalVersionOf, legalTimelineOf, toLegalVersion } from '../domain/legal-version.js';
import { findPublishedLegalVersions } from '../repositories/legal-document.repository.js';

/** The read a current-version lookup needs; a transaction client or the Prisma service both fit. */
export type LegalCurrentVersionReadClient = Pick<Prisma.TransactionClient, 'legalDocumentVersion'>;

/**
 * The id of the version of a kind in effect at `now`, or null when none is. A consent another module records (the
 * optional recovery email consent, authentication AU-R159) names the privacy policy version it was given under.
 */
export async function findCurrentLegalVersionId(
  client: LegalCurrentVersionReadClient,
  kind: LegalDocumentKind,
  now: Date,
): Promise<string | null> {
  const versions = (await findPublishedLegalVersions(client, [kind], now)).map(toLegalVersion);
  return currentLegalVersionOf(legalTimelineOf(versions, now))?.id ?? null;
}
