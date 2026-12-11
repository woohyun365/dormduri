import { Injectable } from '@nestjs/common';
import { toDateOnlyString } from '@repo/shared/date';
import type {
  HomeDashboardLastSeasonViewerFinalResult,
  HomeDashboardSeasonHistorySummary,
} from '@repo/shared/home';
import type { Prisma } from '@repo/database/client';
import type { Campus } from '@repo/database/enums';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { formatKstDate } from '../../platform/time/kst-date.js';
import { activeMemberWhere } from '../../members/relations/member-relation.fragments.js';

const seasonHistorySeasonSelect = {
  id: true,
  name: true,
  preparationStartDate: true,
  matchingStartDate: true,
  seasonEndDate: true,
  createdAt: true,
} satisfies Prisma.SeasonSelect;

interface GetSeasonHistorySummaryInput {
  campusCode: Campus;
  userId: string;
  now: Date;
  campusOperated: boolean;
}

@Injectable()
export class HomeDashboardHistoryQuery {
  constructor(private readonly prisma: PrismaService) {}

  async getSeasonHistorySummary(
    input: GetSeasonHistorySummaryInput,
  ): Promise<HomeDashboardSeasonHistorySummary> {
    if (!input.campusOperated) {
      return { lastSeason: null };
    }

    const today = formatKstDate(input.now);
    const seasons = await this.prisma.season.findMany({
      where: { campusCode: input.campusCode },
      orderBy: [{ seasonEndDate: 'desc' }, { matchingStartDate: 'desc' }, { createdAt: 'desc' }],
      select: seasonHistorySeasonSelect,
    });
    const lastSeason = seasons.find((season) => toDateOnlyString(season.seasonEndDate) < today);

    if (!lastSeason) {
      return { lastSeason: null };
    }

    const viewerHistoryWhere = buildViewerHistoryWhere(lastSeason.id, input.userId);
    const viewerParticipant = await this.prisma.seasonParticipant.findFirst({
      where: {
        seasonId: lastSeason.id,
        userId: input.userId,
        user: activeMemberWhere(),
      },
      select: { id: true },
    });
    const [
      registeredParticipantSnapshots,
      totalMatchSuccess,
      matchedPairRows,
      operatedDormitoryCount,
      viewerRegistrationSnapshotCount,
      viewerSentRequestCount,
      viewerReceivedRequestCount,
      viewerConversationCount,
      viewerMatchedSuccessCount,
      viewerUnmatchedAfterSuccessCount,
      viewerLatestMatchRow,
    ] = await Promise.all([
      this.prisma.seasonParticipantProfileHistory.findMany({
        where: {
          seasonId: lastSeason.id,
          source: 'SEASON_REGISTRATION',
          registeredAtSnapshot: { not: null },
          redactedAt: null,
        },
        select: { participantId: true },
        distinct: ['participantId'],
      }),
      this.prisma.seasonMatchHistoryEntry.count({
        where: buildSuccessfulHistoryWhere(lastSeason.id),
      }),
      this.prisma.seasonMatchHistoryEntry.groupBy({
        by: ['pairKey'],
        where: buildSuccessfulHistoryWhere(lastSeason.id),
      }),
      this.prisma.seasonDormitoryOperation.count({
        where: { seasonId: lastSeason.id, isOperated: true },
      }),
      viewerParticipant
        ? this.prisma.seasonParticipantProfileHistory.count({
            where: {
              seasonId: lastSeason.id,
              participantId: viewerParticipant.id,
              source: 'SEASON_REGISTRATION',
              registeredAtSnapshot: { not: null },
              redactedAt: null,
            },
            take: 1,
          })
        : Promise.resolve(0),
      this.prisma.seasonMatchHistoryEntry.count({
        where: {
          ...viewerHistoryWhere,
          entryType: 'REQUEST',
          viewerRequested: true,
        },
      }),
      this.prisma.seasonMatchHistoryEntry.count({
        where: {
          ...viewerHistoryWhere,
          entryType: 'REQUEST',
          viewerRequested: false,
        },
      }),
      this.prisma.seasonMatchHistoryEntry.count({
        where: {
          ...viewerHistoryWhere,
          entryType: 'MATCH',
        },
      }),
      this.prisma.seasonMatchHistoryEntry.count({
        where: {
          ...viewerHistoryWhere,
          entryType: 'MATCH',
          entryResult: 'MATCHED_SUCCESS',
        },
        take: 1,
      }),
      this.prisma.seasonMatchHistoryEntry.count({
        where: {
          ...viewerHistoryWhere,
          entryType: 'MATCH',
          entryResult: 'UNMATCHED_AFTER_SUCCESS',
        },
        take: 1,
      }),
      this.prisma.seasonMatchHistoryEntry.findFirst({
        where: {
          ...viewerHistoryWhere,
          entryType: 'MATCH',
          entryResult: { in: ['MATCHED_SUCCESS', 'UNMATCHED_AFTER_SUCCESS'] },
        },
        orderBy: [{ matchedAt: 'desc' }, { finalizedAt: 'desc' }],
        select: {
          counterpartNicknameSnapshot: true,
          counterpartRedactedAt: true,
        },
      }),
    ]);

    const totalParticipants = registeredParticipantSnapshots.length;
    const viewerHadRegistration = viewerRegistrationSnapshotCount > 0;
    const viewerHadMatchSuccess = viewerMatchedSuccessCount > 0;

    return {
      lastSeason: {
        id: lastSeason.id,
        name: lastSeason.name,
        totalParticipants,
        totalMatchSuccess,
        viewerHadRegistration,
        viewerHadMatchSuccess,
        viewerActivity: {
          sentRequestCount: viewerSentRequestCount,
          receivedRequestCount: viewerReceivedRequestCount,
          conversationCount: viewerConversationCount,
          finalResult: resolveViewerFinalResult({
            viewerHadRegistration,
            viewerHadMatchSuccess,
            viewerHadUnmatchedAfterSuccess: viewerUnmatchedAfterSuccessCount > 0,
          }),
          matchedPartnerNickname:
            viewerLatestMatchRow?.counterpartRedactedAt === null
              ? viewerLatestMatchRow.counterpartNicknameSnapshot
              : null,
        },
        aggregate: {
          matchedPairCount: matchedPairRows.length,
          operatedDormitoryCount,
        },
      },
    };
  }
}

function buildViewerHistoryWhere(
  seasonId: string,
  userId: string,
): Prisma.SeasonMatchHistoryEntryWhereInput {
  return {
    seasonId,
    viewerRedactedAt: null,
    viewerParticipant: {
      userId,
      user: activeMemberWhere(),
    },
  };
}

function resolveViewerFinalResult(input: {
  viewerHadRegistration: boolean;
  viewerHadMatchSuccess: boolean;
  viewerHadUnmatchedAfterSuccess: boolean;
}): HomeDashboardLastSeasonViewerFinalResult {
  if (!input.viewerHadRegistration) {
    return 'NOT_PARTICIPATED';
  }
  if (input.viewerHadMatchSuccess) {
    return 'MATCHED';
  }
  if (input.viewerHadUnmatchedAfterSuccess) {
    return 'UNMATCHED_AFTER_SUCCESS';
  }
  return 'NO_MATCH';
}

function buildSuccessfulHistoryWhere(seasonId: string): Prisma.SeasonMatchHistoryEntryWhereInput {
  return {
    seasonId,
    entryResult: 'MATCHED_SUCCESS',
    viewerRedactedAt: null,
    viewerParticipant: {
      user: activeMemberWhere(),
    },
  };
}
