import type { LegalDocumentKind } from '@repo/legal-contract';
import { toLegalKstDate } from '@repo/legal-util';
import type { Prisma } from '@repo/database/client';

type LegalVersionReader = Pick<Prisma.TransactionClient, 'legalDocumentVersion'>;

/** An approved significant version whose revision notice mails are not queued yet. */
export interface LegalRevisionNoticeDue {
  readonly id: string;
  readonly kind: LegalDocumentKind;
  /** Prisma returns the `@db.Date` column as that calendar date at 00:00 UTC. */
  readonly effectiveDate: Date;
  readonly changeSummary: string;
}

/**
 * Significant versions that need the revision notice mail (legal-basis LB-R10): not withdrawn, the
 * notice started (`publishedAt <= now`), not in effect yet (the effective date is after today in KST,
 * so the effective instant 00:00 KST is still ahead) and no notice row. Oldest approval first.
 */
export function findRevisionNoticeDueVersions(
  client: LegalVersionReader,
  now: Date,
): Promise<LegalRevisionNoticeDue[]> {
  return client.legalDocumentVersion.findMany({
    where: {
      noticeClass: 'SIGNIFICANT',
      withdrawnAt: null,
      publishedAt: { lte: now },
      effectiveDate: { gt: new Date(`${toLegalKstDate(now)}T00:00:00.000Z`) },
      revisionNotice: { is: null },
    },
    orderBy: [{ publishedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, kind: true, effectiveDate: true, changeSummary: true },
  });
}

/**
 * Whether the revision notice of a version may still go out: the version exists and is not withdrawn.
 * Auth mail dispatch reads it before each notice mail, so a version withdrawn during its notice sends
 * nothing more.
 */
export async function isLegalRevisionNoticeLive(
  client: LegalVersionReader,
  legalVersionId: string,
): Promise<boolean> {
  const version = await client.legalDocumentVersion.findUnique({
    where: { id: legalVersionId },
    select: { withdrawnAt: true },
  });
  return version !== null && version.withdrawnAt === null;
}
