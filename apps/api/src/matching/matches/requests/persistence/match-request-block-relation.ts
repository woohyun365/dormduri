import type { Prisma } from '@repo/database/client';

/**
 * Whether either member has an active block on the other. Matching policy "사용자 차단" blocks a match request at the
 * source in both directions, so request create and accept read this with their own Serializable transaction client:
 * a block that commits at the same time then conflicts with that transaction instead of slipping past the check.
 */
export async function hasActiveBlockBetweenUsers(
  tx: Prisma.TransactionClient,
  firstUserId: string,
  secondUserId: string,
): Promise<boolean> {
  const activeBlock = await tx.userBlock.findFirst({
    where: {
      unblockedAt: null,
      OR: [
        { blockerUserId: firstUserId, blockedUserId: secondUserId },
        { blockerUserId: secondUserId, blockedUserId: firstUserId },
      ],
    },
    select: { id: true },
  });

  return activeBlock !== null;
}
