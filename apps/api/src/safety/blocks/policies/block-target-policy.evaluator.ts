import { Inject, Injectable } from '@nestjs/common';
import { findMemberContext } from '#user/members/context/member-context.reader.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import type { Prisma } from '@repo/database/client';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  BLOCK_PARTICIPATION_PORT,
  type BlockParticipationPort,
} from '#matching/season-participants/ports/block-participation.port.js';
import { blockErrors } from '../errors/block.errors.js';

export interface ResolvedBlockTarget {
  seasonId: string;
  targetUserId: string;
}

type BlockPolicyClient = Prisma.TransactionClient;

@Injectable()
export class BlockTargetPolicyEvaluator {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BLOCK_PARTICIPATION_PORT)
    private readonly participation: BlockParticipationPort,
  ) {}

  async resolveCreateTarget(input: {
    authUser: AuthenticatedUserContext;
    targetUserId: string;
    now: Date;
    client?: BlockPolicyClient;
  }): Promise<ResolvedBlockTarget> {
    if (input.authUser.id === input.targetUserId) {
      throw blockErrors.targetNotBlockable();
    }

    const viewer = await findMemberContext(input.client ?? this.prisma, input.authUser.id);
    if (!viewer || viewer.deletedAt) {
      throw blockErrors.targetNotBlockable();
    }

    const blocker = await this.participation.findBlocker(
      { userId: viewer.id, campus: viewer.campus, now: input.now },
      input.client,
    );
    if (!blocker) {
      throw blockErrors.targetNotBlockable();
    }

    const target = await this.participation.findTarget(
      {
        seasonId: blocker.seasonId,
        userId: input.targetUserId,
        campus: viewer.campus,
        gender: viewer.gender,
      },
      input.client,
    );
    if (!target) {
      throw blockErrors.targetNotBlockable();
    }

    if (
      await this.hasActiveMatchBetweenParticipants({
        client: input.client,
        seasonId: blocker.seasonId,
        leftParticipantId: blocker.participantId,
        rightParticipantId: target.participantId,
      })
    ) {
      throw blockErrors.activeMatchBlockNotAllowed();
    }

    return { seasonId: blocker.seasonId, targetUserId: input.targetUserId };
  }

  private async hasActiveMatchBetweenParticipants(input: {
    client?: BlockPolicyClient;
    seasonId: string;
    leftParticipantId: string;
    rightParticipantId: string;
  }): Promise<boolean> {
    const db = input.client ?? this.prisma;
    const activeMatch = await db.activeMatch.findFirst({
      where: {
        seasonId: input.seasonId,
        status: 'ACTIVE',
        endedAt: null,
        OR: [
          {
            participantAId: input.leftParticipantId,
            participantBId: input.rightParticipantId,
          },
          {
            participantAId: input.rightParticipantId,
            participantBId: input.leftParticipantId,
          },
        ],
      },
      select: { id: true },
    });

    return activeMatch !== null;
  }
}
