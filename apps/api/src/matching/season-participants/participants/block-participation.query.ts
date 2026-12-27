import { Injectable, Inject } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { Campus, Gender } from '@repo/database/enums';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  activeMemberWhere,
  isWithdrawnMember,
  memberRefRelationSelect,
} from '#user/members/relations/member-relation.fragments.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../seasons/ports/season-context.port.js';
import { resolveCampusServiceState } from '../../seasons/runtime/campus-service-state.query.js';
import { SeasonParticipantsService } from '../application/season-participants.service.js';
import type { BlockParticipationPort } from '../ports/block-participation.port.js';
import {
  currentSeasonParticipantSelect,
  mapCurrentSeasonParticipantRecord,
  type CurrentSeasonParticipantRecord,
} from './season-participant-records.js';

@Injectable()
export class BlockParticipationQuery implements BlockParticipationPort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SEASON_CONTEXT_PORT)
    private readonly seasons: SeasonContextPort,
    private readonly participants: SeasonParticipantsService,
  ) {}

  async findBlocker(
    input: { userId: string; campus: Campus; now: Date },
    client?: Prisma.TransactionClient,
  ) {
    const { seasonContext } = await resolveCampusServiceState(
      this.prisma,
      this.seasons,
      input.campus,
      input.now,
    );
    if (!seasonContext) {
      return null;
    }

    const seasonId = seasonContext.season.id;
    const participant = await this.participants.findCurrentSeasonParticipant(
      input.userId,
      seasonId,
      client,
    );
    return participant && isPresent(participant)
      ? { seasonId, participantId: participant.id }
      : null;
  }

  async findTarget(
    input: { seasonId: string; userId: string; campus: Campus; gender: Gender },
    client: Prisma.TransactionClient = this.prisma,
  ) {
    const participant = await client.seasonParticipant.findFirst({
      where: {
        seasonId: input.seasonId,
        userId: input.userId,
        // The cohort values fixed at season entry: a withdrawn target has no profile basics row.
        campusCodeSnapshot: input.campus,
        genderSnapshot: input.gender,
      },
      select: { ...currentSeasonParticipantSelect, user: memberRefRelationSelect },
    });
    if (!participant || isWithdrawnMember(participant.user) || !isPresent(participant)) {
      return null;
    }
    return { participantId: mapCurrentSeasonParticipantRecord(participant).id };
  }

  async findVisibleNicknames(input: {
    userIds: string[];
    campus: Campus;
    gender: Gender;
    now: Date;
  }) {
    const currentSeason = await this.prisma.season.findFirst({
      where: {
        campusCode: input.campus,
        preparationStartDate: { lte: input.now },
        seasonEndDate: { gte: input.now },
      },
      select: { id: true },
      orderBy: [{ matchingStartDate: 'desc' }, { id: 'desc' }],
    });
    if (!currentSeason) {
      return new Map<string, string>();
    }

    const participants = await this.prisma.seasonParticipant.findMany({
      where: {
        seasonId: currentSeason.id,
        userId: { in: input.userIds },
        user: activeMemberWhere({ campus: input.campus, gender: input.gender }),
      },
      select: currentSeasonParticipantSelect,
    });
    return new Map(
      participants.flatMap((participant) =>
        participant.profile && isPresent(participant)
          ? [[participant.userId, participant.profile.nicknameSnapshot] as const]
          : [],
      ),
    );
  }
}

function isPresent(
  participant: Pick<
    CurrentSeasonParticipantRecord,
    'hiddenByAdminAt' | 'deactivatedAt' | 'participantStatus'
  >,
): boolean {
  return (
    participant.hiddenByAdminAt === null &&
    participant.deactivatedAt === null &&
    participant.participantStatus !== 'WITHDRAWN' &&
    participant.participantStatus !== 'EXPIRED'
  );
}
