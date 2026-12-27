import type { Prisma } from '@repo/database/client';
import { carryUserBlocks } from '@repo/database/sql';

// A block another member holds against a withdrawn account also covers the account signed up again
// (incident-enforcement.md IE-R10). That copy (`carriedFromBlockId`) hides the two members from each other like any block,
// but its owner did not make it: block.repository.ts leaves copies out of what the owner lists, counts, makes and lifts.

/** Whether a member who has not withdrawn blocks this one. */
export async function isBlockedByCurrentMemberTx(
  tx: Pick<Prisma.TransactionClient, 'userBlock'>,
  userId: string,
): Promise<boolean> {
  const block = await tx.userBlock.findFirst({
    where: {
      blockedUserId: userId,
      carriedFromBlockId: null,
      unblockedAt: null,
      blocker: { deletedAt: null },
    },
    select: { id: true },
  });
  return block !== null;
}

/** One statement, also when there is no block to carry. */
export async function carryBlocksTx(
  tx: Pick<Prisma.TransactionClient, '$queryRawTyped'>,
  input: { withdrawnUserIds: readonly string[]; userId: string; now: Date },
): Promise<void> {
  await tx.$queryRawTyped(carryUserBlocks([...input.withdrawnUserIds], input.userId, input.now));
}

/** The copies end with the block they came from. */
export async function deleteCarriedBlocksTx(
  tx: Pick<Prisma.TransactionClient, 'userBlock'>,
  blockId: string,
): Promise<void> {
  await tx.userBlock.deleteMany({ where: { carriedFromBlockId: blockId } });
}
