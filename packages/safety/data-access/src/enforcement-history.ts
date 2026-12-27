import type { Prisma } from '@repo/database/client';
import {
  sanctionHistoryStart,
  type ContentMeasureStatus,
  type SanctionStepKind,
} from '@repo/safety-util';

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

const LATEST_FIRST = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

export interface EnforcementHistory {
  readonly sanctions: readonly Prisma.SanctionGetPayload<{ select: typeof SANCTION_SELECT }>[];
  readonly contentMeasures: readonly Prisma.ContentMeasureGetPayload<{
    select: typeof CONTENT_MEASURE_SELECT;
  }>[];
}

type SanctionRow = EnforcementHistory['sanctions'][number];
type ContentMeasureRow = EnforcementHistory['contentMeasures'][number];

/** The measures of one member that count toward the next step, latest first. There is at least one. */
export interface CountedMeasures extends EnforcementHistory {
  readonly userId: string;
  readonly sanctions: readonly (SanctionRow & { readonly kind: SanctionStepKind })[];
  readonly contentMeasures: readonly (ContentMeasureRow & {
    readonly status: Exclude<ContentMeasureStatus, 'RESTORED'>;
  })[];
}

/**
 * What of these members' last three years counts toward the next step (incident-enforcement.md IE-R10): a warning or a
 * heavier sanction not taken back, and a text or nickname not restored. A member with no such measure is left out.
 */
export async function readCountedMeasures(
  client: EnforcementHistoryClient,
  userIds: readonly string[],
  now: Date,
): Promise<CountedMeasures[]> {
  const where = {
    targetUserId: { in: [...userIds] },
    createdAt: { gte: sanctionHistoryStart(now) },
  };
  const sanctions = await client.sanction.findMany({
    where: { ...where, revokedAt: null },
    orderBy: LATEST_FIRST,
    select: { ...SANCTION_SELECT, targetUserId: true },
  });
  const contentMeasures = await client.contentMeasure.findMany({
    where,
    orderBy: LATEST_FIRST,
    select: { ...CONTENT_MEASURE_SELECT, targetUserId: true },
  });
  return userIds.flatMap((userId) => {
    const counted = {
      userId,
      sanctions: sanctions.flatMap(({ targetUserId, kind, ...row }) =>
        targetUserId === userId && kind !== 'FEEDBACK' ? [{ ...row, kind }] : [],
      ),
      contentMeasures: contentMeasures.flatMap(({ targetUserId, status, ...row }) =>
        targetUserId === userId && status !== 'RESTORED' ? [{ ...row, status }] : [],
      ),
    };
    return counted.sanctions.length + counted.contentMeasures.length > 0 ? [counted] : [];
  });
}

/** What a member got in the last three years, latest first: what the next step is suggested from. */
export async function readEnforcementHistory(
  client: EnforcementHistoryClient,
  userId: string,
  now: Date,
): Promise<EnforcementHistory> {
  const where = { targetUserId: userId, createdAt: { gte: sanctionHistoryStart(now) } };
  const orderBy = LATEST_FIRST;
  const sanctions = await client.sanction.findMany({ where, orderBy, select: SANCTION_SELECT });
  const contentMeasures = await client.contentMeasure.findMany({
    where,
    orderBy,
    select: CONTENT_MEASURE_SELECT,
  });
  return { sanctions, contentMeasures };
}
