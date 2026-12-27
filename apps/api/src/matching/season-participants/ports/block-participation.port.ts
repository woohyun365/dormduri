import type { Prisma } from '@repo/database/client';
import type { Campus, Gender } from '@repo/database/enums';

export const BLOCK_PARTICIPATION_PORT = Symbol('BLOCK_PARTICIPATION_PORT');

export interface BlockParticipant {
  participantId: string;
}

/**
 * What a block needs to know about the current season. A participant that an administrator hid, or that is deactivated,
 * withdrawn or expired, is answered like one that does not exist.
 */
export interface BlockParticipationPort {
  /** The season and participation the blocking member acts from; null when the campus runs no season now. */
  findBlocker(
    input: { userId: string; campus: Campus; now: Date },
    client?: Prisma.TransactionClient,
  ): Promise<(BlockParticipant & { seasonId: string }) | null>;

  /** The participation of the member to block, among those of the blocking member's campus and gender. */
  findTarget(
    input: { seasonId: string; userId: string; campus: Campus; gender: Gender },
    client?: Prisma.TransactionClient,
  ): Promise<BlockParticipant | null>;

  /** Season nicknames, by user id, of the members the viewer can still see. */
  findVisibleNicknames(input: {
    userIds: string[];
    campus: Campus;
    gender: Gender;
    now: Date;
  }): Promise<ReadonlyMap<string, string>>;
}
