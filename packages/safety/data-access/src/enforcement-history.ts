import type { Prisma } from '@repo/database/client';
import { sanctionHistoryStart } from '@repo/safety-util';

export type EnforcementHistoryClient = Pick<
  Prisma.TransactionClient,
  'sanction' | 'contentMeasure'
>;

const SANCTION_SELECT = {
  id: true,
  kind: true,
  severity: true,
  reason: true,
  startsAt: true,
  endsAt: true,
  revokedAt: true,
  replacedBySanctionId: true,
  createdAt: true,
} as const satisfies Prisma.SanctionSelect;

const CONTENT_MEASURE_SELECT = {
  id: true,
  targetType: true,
  status: true,
  reason: true,
  hiddenAt: true,
  closedAt: true,
  createdAt: true,
} as const satisfies Prisma.ContentMeasureSelect;

export interface EnforcementHistory {
  readonly sanctions: readonly Prisma.SanctionGetPayload<{ select: typeof SANCTION_SELECT }>[];
  readonly contentMeasures: readonly Prisma.ContentMeasureGetPayload<{
    select: typeof CONTENT_MEASURE_SELECT;
  }>[];
}

/** What a member got in the last three years, latest first: what the next step is suggested from. */
export async function readEnforcementHistory(
  client: EnforcementHistoryClient,
  userId: string,
  now: Date,
): Promise<EnforcementHistory> {
  const where = { targetUserId: userId, createdAt: { gte: sanctionHistoryStart(now) } };
  const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
  const sanctions = await client.sanction.findMany({ where, orderBy, select: SANCTION_SELECT });
  const contentMeasures = await client.contentMeasure.findMany({
    where,
    orderBy,
    select: CONTENT_MEASURE_SELECT,
  });
  return { sanctions, contentMeasures };
}
