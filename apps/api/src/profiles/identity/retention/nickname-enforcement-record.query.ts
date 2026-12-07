import type { Prisma } from '@repo/database/client';

// Account deletion hold source: policy enforcement changed the user's nickname at or after `since`.
export async function hasNicknameEnforcementRecordSinceTx(
  tx: Pick<Prisma.TransactionClient, 'userDisplayIdentityNicknameChangeEvent'>,
  input: { userId: string; since: Date },
): Promise<boolean> {
  const event = await tx.userDisplayIdentityNicknameChangeEvent.findFirst({
    where: {
      userId: input.userId,
      source: 'POLICY_ENFORCEMENT',
      changedAt: { gte: input.since },
    },
    select: { id: true },
  });
  return event !== null;
}
