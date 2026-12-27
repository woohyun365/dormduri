import type { Prisma } from '@repo/database/client';

/**
 * Whether the member has a measure that counts toward the next one (incident-enforcement.md IE-R10): a warning or a
 * heavier sanction not taken back, or a content measure not restored, made at or after `since`.
 */
export async function hasCountedMeasureTx(
  tx: Pick<Prisma.TransactionClient, 'sanction' | 'contentMeasure'>,
  input: { userId: string; since: Date },
): Promise<boolean> {
  const sanction = await tx.sanction.findFirst({
    where: {
      targetUserId: input.userId,
      kind: { not: 'FEEDBACK' },
      revokedAt: null,
      createdAt: { gte: input.since },
    },
    select: { id: true },
  });
  if (sanction) return true;

  const measure = await tx.contentMeasure.findFirst({
    where: {
      targetUserId: input.userId,
      status: { in: ['HIDDEN', 'DELETED'] },
      createdAt: { gte: input.since },
    },
    select: { id: true },
  });
  return measure !== null;
}
