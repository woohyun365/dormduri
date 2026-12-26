import type { Prisma } from '@repo/database/client';

export const BOOKMARK_BLOCK_SIDE_EFFECT_PORT = Symbol('BOOKMARK_BLOCK_SIDE_EFFECT_PORT');

export interface BookmarkBlockSideEffectPort {
  /**
   * Removes the active bookmarks between two users when one blocks the other.
   *
   * Social-safety owns the block transaction, but bookmarks owns the bookmark rows.
   */
  softDeleteActiveBetweenUsers(input: {
    client: Pick<Prisma.TransactionClient, 'userBookmark'>;
    firstUserId: string;
    secondUserId: string;
    now: Date;
  }): Promise<number>;
}
